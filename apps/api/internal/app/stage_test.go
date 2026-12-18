package app

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gorilla/websocket"
	"github.com/jackc/pgx/v5/pgxpool"
)

type stageEnv struct {
	t      *testing.T
	server *httptest.Server
	group  int64
	ids    []int64 // host, target, third, fourth, outsider
	tokens []string
	names  []string
	users  []string
}

// Four members drawn in a ring (host -> target -> third -> fourth -> host) and one outsider.
func newStageEnv(t *testing.T) *stageEnv {
	t.Helper()
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("set TEST_DATABASE_URL to an isolated test database")
	}
	var err error
	db, err = pgxpool.New(context.Background(), url)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(db.Close)
	if err = initDB(); err != nil {
		t.Fatal(err)
	}
	e := &stageEnv{t: t}
	for i := 0; i < 5; i++ {
		var id int64
		username := fmt.Sprintf("%s@example.com", token()[:12])
		name := fmt.Sprintf("Pessoa%c", 'A'+i)
		if err = db.QueryRow(ctx, "insert into users(username,name,password) values($1,$2,'unused') returning id", username, name).Scan(&id); err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { db.Exec(ctx, "delete from users where id=$1", id) })
		tok := token()
		if _, err = db.Exec(ctx, "insert into sessions(token,user_id,expires_at) values($1,$2,now()+interval '1 day')", hash(tok), id); err != nil {
			t.Fatal(err)
		}
		e.ids, e.tokens, e.names, e.users = append(e.ids, id), append(e.tokens, tok), append(e.names, name), append(e.users, username)
	}
	if err = db.QueryRow(ctx, "insert into groups(name,owner_id,invite,status) values('grupo de teste',$1,$2,'drawn') returning id", e.ids[0], token()).Scan(&e.group); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Exec(ctx, "delete from groups where id=$1", e.group) })
	for i := 0; i < 4; i++ {
		if _, err = db.Exec(ctx, "insert into members(group_id,user_id) values($1,$2)", e.group, e.ids[i]); err != nil {
			t.Fatal(err)
		}
		if _, err = db.Exec(ctx, "insert into results(group_id,giver,recipient) values($1,$2,$3)", e.group, e.ids[i], e.ids[(i+1)%4]); err != nil {
			t.Fatal(err)
		}
	}
	e.server = httptest.NewServer(newHandler())
	t.Cleanup(e.server.Close)
	return e
}

// call returns the status and raw body.
func (e *stageEnv) call(who int, method, path string, payload any) (int, string) {
	e.t.Helper()
	var b io.Reader
	if payload != nil {
		raw, _ := json.Marshal(payload)
		b = bytes.NewReader(raw)
	}
	req, _ := http.NewRequest(method, e.server.URL+fmt.Sprintf("/api/groups/%d", e.group)+path, b)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Origin", e.server.URL)
	if who >= 0 {
		req.AddCookie(&http.Cookie{Name: "session", Value: e.tokens[who]})
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		e.t.Fatal(err)
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(resp.Body)
	return resp.StatusCode, string(raw)
}

func (e *stageEnv) want(status int, who int, method, path string, payload any) map[string]any {
	e.t.Helper()
	got, raw := e.call(who, method, path, payload)
	if got != status {
		e.t.Fatalf("%s %s as %d: got %d want %d: %s", method, path, who, got, status, raw)
	}
	var out map[string]any
	_ = json.Unmarshal([]byte(raw), &out)
	return out
}

func clueIDs(state map[string]any) []int64 {
	var ids []int64
	for _, c := range state["clues"].([]any) {
		ids = append(ids, int64(c.(map[string]any)["id"].(float64)))
	}
	return ids
}

var hostRoutes = []struct{ method, path string }{
	{"GET", "/stage"}, {"POST", "/stage/clues"}, {"PUT", "/stage/clues/1"}, {"DELETE", "/stage/clues/1"}, {"POST", "/stage/order"},
	{"POST", "/stage/start"}, {"POST", "/stage/next"}, {"POST", "/stage/back"}, {"POST", "/stage/end"}, {"POST", "/stage/reset"},
}

func TestStageIsAbsentWithoutTheServerSwitch(t *testing.T) {
	e := newStageEnv(t)
	t.Setenv("LIVE_REVEAL_EMAILS", "")
	_, unknown := e.call(0, "GET", "/nothing-here", nil)
	for _, r := range hostRoutes {
		for _, who := range []int{0, 1} {
			status, body := e.call(who, r.method, r.path, map[string]string{"body": "x"})
			if status != 404 || body != unknown {
				t.Fatalf("%s %s as %d: %d %q (want the unknown-route 404 %q)", r.method, r.path, who, status, body, unknown)
			}
		}
	}
	// Even a started show is invisible to the group when the switch is off.
	t.Setenv("LIVE_REVEAL_EMAILS", e.users[0])
	e.want(200, 0, "POST", "/stage/clues", map[string]string{"body": "uma dica"})
	e.want(200, 0, "POST", "/stage/start", nil)
	t.Setenv("LIVE_REVEAL_EMAILS", "")
	e.want(404, 1, "GET", fmt.Sprintf("/stage/show/%d", e.ids[0]), nil)
	group := e.want(200, 1, "GET", "", nil)
	if _, ok := group["stage"]; ok {
		t.Fatalf("group page mentions it: %v", group)
	}
}

func TestStageHostRoutesNeedTheFlagAndAMembership(t *testing.T) {
	e := newStageEnv(t)
	// Listed with different case and spaces, among others.
	t.Setenv("LIVE_REVEAL_EMAILS", " other@example.com ,  "+strings.ToUpper(e.users[0])+" ,")
	_, unknown := e.call(0, "GET", "/nothing-here", nil)
	for _, who := range []int{1, 2, 4} {
		for _, r := range hostRoutes {
			if status, body := e.call(who, r.method, r.path, map[string]string{"body": "x"}); status != 404 || body != unknown {
				t.Fatalf("%s %s as unlisted %d: %d %q", r.method, r.path, who, status, body)
			}
		}
	}
	// Nobody signed in learns nothing either: the same 404, not a 401.
	for _, r := range hostRoutes {
		if status, body := e.call(-1, r.method, r.path, map[string]string{"body": "x"}); status != 404 || body != unknown {
			t.Fatalf("anonymous %s %s: %d %q", r.method, r.path, status, body)
		}
	}
	show := fmt.Sprintf("/stage/show/%d", e.ids[0])
	if status, body := e.call(-1, "GET", show, nil); status != 404 || body != unknown {
		t.Fatalf("anonymous view: %d %q", status, body)
	}
	// Listed but not a member of the group: same 404.
	t.Setenv("LIVE_REVEAL_EMAILS", e.users[4])
	e.want(404, 4, "GET", "/stage", nil)
	// Listed member of a group that was not drawn yet: told why.
	t.Setenv("LIVE_REVEAL_EMAILS", e.users[0])
	if _, err := db.Exec(ctx, "update groups set status='open' where id=$1", e.group); err != nil {
		t.Fatal(err)
	}
	e.want(400, 0, "GET", "/stage", nil)
	if _, err := db.Exec(ctx, "update groups set status='drawn' where id=$1", e.group); err != nil {
		t.Fatal(err)
	}
	e.want(200, 0, "GET", "/stage", nil)
	// The group page only offers it to the listed member.
	if g := e.want(200, 0, "GET", "", nil); g["stage"] == nil || g["stage"].(map[string]any)["host"] != true {
		t.Fatalf("host does not see the entry: %v", g)
	}
	if g := e.want(200, 1, "GET", "", nil); g["stage"] != nil {
		t.Fatalf("member sees an entry: %v", g)
	}
}

func TestStageValidationAndEditing(t *testing.T) {
	e := newStageEnv(t)
	t.Setenv("LIVE_REVEAL_EMAILS", e.users[0])
	for _, bad := range []map[string]string{
		{"body": ""}, {"body": "   "}, {"body": strings.Repeat("a", 161)}, {"body": "linha\nnova"}, {"body": "ok", "art": "abc"}, {"body": "ok", "art": "1"},
		{"body": "ok", "art": "🎁"}, {"body": "ok", "art": "Cafe"}, {"body": "ok", "art": " cafe"}, {"body": "ok", "art": "cafe\u200b"},
		{"body": "ok", "art": "../cafe"}, {"body": "ok", "art": strings.Repeat("a", 25)}, {"body": "ok", "art": "<svg onload=x>"},
	} {
		e.want(400, 0, "POST", "/stage/clues", bad)
	}
	e.want(200, 0, "POST", "/stage/clues", map[string]string{"body": strings.Repeat("é", 160), "art": "presente"})
	state := e.want(200, 0, "POST", "/stage/clues", map[string]string{"body": "segunda"})
	state = e.want(200, 0, "POST", "/stage/clues", map[string]string{"body": "terceira", "art": "estrela"})
	ids := clueIDs(state)
	if len(ids) != 3 {
		t.Fatalf("clues: %v", state)
	}
	// Edit, reorder, delete.
	e.want(200, 0, "PUT", fmt.Sprintf("/stage/clues/%d", ids[1]), map[string]string{"body": "segunda editada", "art": ""})
	e.want(400, 0, "PUT", fmt.Sprintf("/stage/clues/%d", ids[1]), map[string]string{"body": ""})
	e.want(400, 0, "POST", "/stage/order", map[string]any{"ids": []int64{ids[0], ids[1]}})
	e.want(400, 0, "POST", "/stage/order", map[string]any{"ids": []int64{ids[0], ids[0], ids[1]}})
	e.want(400, 0, "POST", "/stage/order", map[string]any{"ids": []int64{ids[0], ids[1], 999999}})
	state = e.want(200, 0, "POST", "/stage/order", map[string]any{"ids": []int64{ids[2], ids[0], ids[1]}})
	if got := clueIDs(state); got[0] != ids[2] || got[1] != ids[0] || got[2] != ids[1] {
		t.Fatalf("order: %v", got)
	}
	state = e.want(200, 0, "DELETE", fmt.Sprintf("/stage/clues/%d", ids[0]), nil)
	if len(clueIDs(state)) != 2 {
		t.Fatalf("delete: %v", state)
	}
	e.want(400, 0, "DELETE", fmt.Sprintf("/stage/clues/%d", ids[0]), nil)
	// A host cannot touch someone else's clue, and the limit holds.
	t.Setenv("LIVE_REVEAL_EMAILS", e.users[0]+","+e.users[1])
	e.want(400, 1, "PUT", fmt.Sprintf("/stage/clues/%d", ids[1]), map[string]string{"body": "invasão"})
	if got := e.want(200, 0, "GET", "/stage", nil); got["clues"].([]any)[1].(map[string]any)["body"] != "segunda editada" {
		t.Fatalf("someone else's clue changed: %v", got)
	}
	for i := 0; i < stageMaxClues; i++ {
		status, _ := e.call(1, "POST", "/stage/clues", map[string]string{"body": fmt.Sprintf("item %d", i)})
		if i < stageMaxClues && status != 200 && status != 400 {
			t.Fatalf("status %d", status)
		}
	}
	if n := len(clueIDs(e.want(200, 1, "GET", "/stage", nil))); n != stageMaxClues {
		t.Fatalf("limit: %d clues", n)
	}
	e.want(400, 1, "POST", "/stage/clues", map[string]string{"body": "uma a mais"})
	// A show with no clues cannot start; one with clues cannot be edited once live.
	e.want(200, 2, "GET", "", nil)
	t.Setenv("LIVE_REVEAL_EMAILS", e.users[0]+","+e.users[2])
	if st := e.want(200, 2, "POST", "/stage/start", nil); st["state"] != "draft" {
		t.Fatalf("started with no clues: %v", st)
	}
	e.want(200, 0, "POST", "/stage/start", nil)
	e.want(400, 0, "POST", "/stage/clues", map[string]string{"body": "tarde demais"})
	e.want(400, 0, "POST", "/stage/order", map[string]any{"ids": []int64{}})
	e.want(400, 0, "DELETE", fmt.Sprintf("/stage/clues/%d", ids[1]), nil)
	e.want(200, 0, "POST", "/stage/reset", nil)
	e.want(200, 0, "POST", "/stage/clues", map[string]string{"body": "de novo"})
}

func TestStageShowsOnlyWhatWasRevealed(t *testing.T) {
	e := newStageEnv(t)
	t.Setenv("LIVE_REVEAL_EMAILS", e.users[0])
	secret := []string{"PRIMEIRA-DICA", "SEGUNDA-DICA", "TERCEIRA-DICA"}
	for _, s := range secret {
		e.want(200, 0, "POST", "/stage/clues", map[string]string{"body": s, "art": "presente"})
	}
	show := fmt.Sprintf("/stage/show/%d", e.ids[0])
	// Drafts are not visible to the group.
	e.want(404, 1, "GET", show, nil)
	e.want(200, 0, "POST", "/stage/start", nil)

	view := func(who int) (map[string]any, string) {
		status, raw := e.call(who, "GET", show, nil)
		if status != 200 {
			t.Fatalf("view as %d: %d %s", who, status, raw)
		}
		var out map[string]any
		_ = json.Unmarshal([]byte(raw), &out)
		return out, raw
	}
	targetName := e.names[1]
	for _, who := range []int{1, 2, 3, 0} {
		v, raw := view(who)
		if v["phase"] != "live" || len(v["clues"].([]any)) != 0 || v["total"] != float64(3) {
			t.Fatalf("start view: %s", raw)
		}
		for _, hidden := range append(secret, targetName) {
			if strings.Contains(raw, hidden) {
				t.Fatalf("leaked %q before it was shown: %s", hidden, raw)
			}
		}
		if _, ok := v["target"]; ok {
			t.Fatalf("target in view: %s", raw)
		}
	}
	// One at a time, in order; never the next ones.
	e.want(200, 0, "POST", "/stage/next", nil)
	v, raw := view(2)
	if len(v["clues"].([]any)) != 1 || !strings.Contains(raw, secret[0]) || strings.Contains(raw, secret[1]) || strings.Contains(raw, secret[2]) {
		t.Fatalf("after one: %s", raw)
	}
	e.want(200, 0, "POST", "/stage/next", nil)
	e.want(200, 0, "POST", "/stage/back", nil)
	_, raw = view(2)
	if strings.Contains(raw, secret[1]) {
		t.Fatalf("a hidden hint came back: %s", raw)
	}
	e.want(200, 0, "POST", "/stage/back", nil)
	if st := e.want(200, 0, "POST", "/stage/back", nil); st["shown"] != float64(0) {
		t.Fatalf("back below zero: %v", st)
	}
	for i := 0; i < 5; i++ {
		e.want(200, 0, "POST", "/stage/next", nil)
	}
	if st := e.want(200, 0, "GET", "/stage", nil); st["shown"] != float64(3) {
		t.Fatalf("next past the end: %v", st)
	}

	// Guesses: members only, never the host or yourself, and no oracle before the end.
	e.want(404, 4, "GET", show, nil)
	e.want(404, 4, "POST", show+"/guess", map[string]int64{"guess": e.ids[2]})
	e.want(400, 0, "POST", show+"/guess", map[string]int64{"guess": e.ids[2]})
	e.want(400, 2, "POST", show+"/guess", map[string]int64{"guess": e.ids[0]})
	e.want(400, 2, "POST", show+"/guess", map[string]int64{"guess": e.ids[2]})
	e.want(400, 2, "POST", show+"/guess", map[string]int64{"guess": e.ids[4]})
	e.want(400, 2, "POST", show+"/guess", map[string]int64{"guess": 999999})
	if r := e.want(200, 2, "POST", show+"/guess", map[string]int64{"guess": e.ids[3]}); len(r) != 1 || r["ok"] != true {
		t.Fatalf("guess response says more than ok: %v", r)
	}
	e.want(200, 2, "POST", show+"/guess", map[string]int64{"guess": e.ids[1]}) // changed her mind: right
	e.want(200, 3, "POST", show+"/guess", map[string]int64{"guess": e.ids[2]}) // wrong
	v, raw = view(2)
	if v["myGuess"] != float64(e.ids[1]) {
		t.Fatalf("own guess: %s", raw)
	}
	for _, other := range []string{"guesses", "correct", "target"} {
		if strings.Contains(raw, other) {
			t.Fatalf("view shows %q before the end: %s", other, raw)
		}
	}
	if _, raw = view(3); strings.Contains(raw, fmt.Sprintf(`"myGuess":%d`, e.ids[1])) {
		t.Fatalf("another member's guess leaked: %s", raw)
	}
	if st := e.want(200, 0, "GET", "/stage", nil); st["guesses"] != float64(2) {
		t.Fatalf("host count: %v", st)
	}

	// The end: a countdown first, with no name, then the name and who got it right.
	e.want(200, 0, "POST", "/stage/end", nil)
	for _, who := range []int{1, 2, 3} {
		v, raw = view(who)
		if v["phase"] != "suspense" || v["revealIn"].(float64) <= 0 || strings.Contains(raw, targetName) || strings.Contains(raw, "target") {
			t.Fatalf("during the countdown: %s", raw)
		}
	}
	e.want(400, 3, "POST", show+"/guess", map[string]int64{"guess": e.ids[1]})
	if _, err := db.Exec(ctx, "update stage_shows set reveal_at=now()-interval '1 second' where group_id=$1", e.group); err != nil {
		t.Fatal(err)
	}
	v, raw = view(3)
	if v["phase"] != "revealed" || v["target"].(map[string]any)["name"] != targetName {
		t.Fatalf("revealed: %s", raw)
	}
	gs := v["guesses"].([]any)
	if len(gs) != 2 || gs[0].(map[string]any)["correct"] != true || gs[1].(map[string]any)["correct"] != false {
		t.Fatalf("guesses: %s", raw)
	}
	// Only the host's own pair: no other pair of the draw shows up anywhere.
	for _, pair := range []string{e.names[1] + e.names[2], e.names[2] + e.names[3], e.names[3] + e.names[0]} {
		if strings.Contains(raw, pair) {
			t.Fatalf("another pair in the view: %s", raw)
		}
	}
	if strings.Contains(raw, `"results"`) || strings.Contains(raw, `"giver"`) || strings.Contains(raw, `"recipient"`) {
		t.Fatalf("draw data in the view: %s", raw)
	}
	g := e.want(200, 3, "GET", "", nil)
	if g["targetId"] != float64(e.ids[0]) || g["stage"].(map[string]any)["live"].([]any)[0].(map[string]any)["finished"] != true {
		t.Fatalf("group page: %v", g)
	}
	if _, ok := g["results"]; ok {
		t.Fatal("group page lists the draw")
	}
	// Starting over hides everything again and forgets the guesses.
	e.want(200, 0, "POST", "/stage/reset", nil)
	e.want(404, 1, "GET", show, nil)
	var guesses int
	db.QueryRow(ctx, "select count(*) from stage_guesses where group_id=$1", e.group).Scan(&guesses)
	if guesses != 0 {
		t.Fatalf("guesses kept after a restart: %d", guesses)
	}
}

func TestStageEventsCarryOnlyTheType(t *testing.T) {
	e := newStageEnv(t)
	t.Setenv("LIVE_REVEAL_EMAILS", e.users[0])
	listenerCtx, cancel := context.WithCancel(context.Background())
	ready := make(chan struct{})
	done := make(chan struct{})
	go func() { defer close(done); listenUpdates(listenerCtx, ready) }()
	select {
	case <-ready:
	case <-time.After(5 * time.Second):
		cancel()
		t.Fatal("listener did not start")
	}
	defer func() { cancel(); <-done }()
	dial := func(who int) *websocket.Conn {
		h := http.Header{}
		h.Set("Origin", e.server.URL)
		h.Set("Cookie", "session="+e.tokens[who])
		c, _, err := websocket.DefaultDialer.Dial("ws"+strings.TrimPrefix(e.server.URL, "http")+fmt.Sprintf("/api/groups/%d/events", e.group), h)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { c.Close() })
		return c
	}
	read := func(c *websocket.Conn, wait time.Duration) (map[string]any, error) {
		c.SetReadDeadline(time.Now().Add(wait))
		var m map[string]any
		return m, c.ReadJSON(&m)
	}
	// Preparing is silent for everybody. (A timed-out read breaks a socket, so each silence check uses its own.)
	quiet := dial(1)
	e.want(200, 0, "POST", "/stage/clues", map[string]string{"body": "dica secreta"})
	if m, err := read(quiet, 400*time.Millisecond); err == nil {
		t.Fatalf("drafting was announced: %v", m)
	}
	member, host := dial(1), dial(0)
	e.want(200, 0, "POST", "/stage/start", nil)
	for _, c := range []*websocket.Conn{member, host} {
		m, err := read(c, 3*time.Second)
		if err != nil || len(m) != 1 || m["type"] != "stage" {
			t.Fatalf("start event: %v %v", m, err)
		}
	}
	e.want(200, 0, "POST", "/stage/next", nil)
	if m, err := read(member, 3*time.Second); err != nil || len(m) != 1 || m["type"] != "stage" {
		t.Fatalf("next event: %v %v", m, err)
	}
	// A click that changes nothing (already at the last note) announces nothing.
	idle := dial(1)
	e.want(200, 0, "POST", "/stage/next", nil)
	if m, err := read(idle, 400*time.Millisecond); err == nil {
		t.Fatalf("a no-op click was announced: %v", m)
	}
}

func TestStageMigrationIsIdempotentAndCascades(t *testing.T) {
	e := newStageEnv(t)
	if err := initDB(); err != nil {
		t.Fatal(err)
	}
	t.Setenv("LIVE_REVEAL_EMAILS", e.users[0])
	e.want(200, 0, "POST", "/stage/clues", map[string]string{"body": "x"})
	if _, err := db.Exec(ctx, "delete from groups where id=$1", e.group); err != nil {
		t.Fatal(err)
	}
	var n int
	db.QueryRow(ctx, "select (select count(*) from stage_shows where group_id=$1)+(select count(*) from stage_clues where group_id=$1)", e.group).Scan(&n)
	if n != 0 {
		t.Fatalf("rows left after the group was deleted: %d", n)
	}
}

// raw returns the whole response, to compare headers too.
func (e *stageEnv) raw(who int, method, path string, payload any) (*http.Response, string) {
	e.t.Helper()
	var b io.Reader
	if payload != nil {
		data, _ := json.Marshal(payload)
		b = bytes.NewReader(data)
	}
	req, _ := http.NewRequest(method, e.server.URL+fmt.Sprintf("/api/groups/%d", e.group)+path, b)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Origin", e.server.URL)
	if who >= 0 {
		req.AddCookie(&http.Cookie{Name: "session", Value: e.tokens[who]})
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		e.t.Fatal(err)
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(resp.Body)
	return resp, string(raw)
}

func TestStageRoutesLookLikeUnknownOnesToEveryoneElse(t *testing.T) {
	e := newStageEnv(t)
	paths := []string{"/stage", "/stage/clues", "/stage/clues/1", "/stage/order", "/stage/start", "/stage/next", "/stage/back", "/stage/end", "/stage/reset",
		fmt.Sprintf("/stage/show/%d", e.ids[0]), fmt.Sprintf("/stage/show/%d/guess", e.ids[0])}
	methods := []string{"GET", "POST", "PUT", "DELETE", "PATCH", "HEAD"}
	same := func(label string, who int) {
		t.Helper()
		for _, path := range paths {
			for _, m := range methods {
				resp, body := e.raw(who, m, path, map[string]string{"body": "x"})
				ref, refBody := e.raw(who, m, "/not-a-route"+path, map[string]string{"body": "x"})
				if resp.StatusCode != 404 || body != refBody || resp.Header.Get("Allow") != "" || resp.Header.Get("Retry-After") != "" ||
					resp.Header.Get("Content-Type") != ref.Header.Get("Content-Type") {
					t.Fatalf("%s: %s %s: %d %q allow=%q (unknown route: %d %q)", label, m, path, resp.StatusCode, body, resp.Header.Get("Allow"), ref.StatusCode, refBody)
				}
			}
		}
	}
	// Switch off: a member, the would-be host, nobody signed in.
	t.Setenv("LIVE_REVEAL_EMAILS", "")
	for _, who := range []int{0, 1, -1} {
		same(fmt.Sprintf("switch off as %d", who), who)
	}
	// Switch on: still the same for the unlisted, the anonymous and the outsider.
	t.Setenv("LIVE_REVEAL_EMAILS", e.users[0])
	for _, who := range []int{1, 2, 4, -1} {
		same(fmt.Sprintf("switch on as %d", who), who)
	}
	// A show that is not started is as absent for the audience as for strangers.
	e.want(404, 1, "GET", fmt.Sprintf("/stage/show/%d", e.ids[0]), nil)
	// The listed host with a wrong method also gets the 404, and no Allow header.
	if resp, body := e.raw(0, "PATCH", "/stage/next", nil); resp.StatusCode != 404 || resp.Header.Get("Allow") != "" {
		t.Fatalf("host with a wrong method: %d %q", resp.StatusCode, body)
	}
}

func TestStageLimitOnlyShowsToTheEntitled(t *testing.T) {
	e := newStageEnv(t)
	t.Setenv("LIVE_REVEAL_EMAILS", e.users[0])
	t.Cleanup(func() { db.Exec(ctx, "delete from rate_limits where key like 'stage:%'") })
	// Hammering as someone unlisted never produces a 429 (or counts anything).
	for i := 0; i < stageRateLimit+20; i++ {
		if status, _ := e.call(1, "POST", "/stage/back", nil); status != 404 {
			t.Fatalf("unlisted request %d: %d", i, status)
		}
	}
	var counted int
	db.QueryRow(ctx, "select count(*) from rate_limits where key=$1", fmt.Sprintf("stage:%d", e.ids[1])).Scan(&counted)
	if counted != 0 {
		t.Fatal("an unlisted account was counted")
	}
	// The host gets the real limit.
	limited := 0
	for i := 0; i < stageRateLimit+10; i++ {
		resp, _ := e.raw(0, "POST", "/stage/back", nil)
		if resp.StatusCode == 429 {
			limited++
			if resp.Header.Get("Retry-After") == "" {
				t.Fatal("429 without Retry-After")
			}
		} else if resp.StatusCode != 200 {
			t.Fatalf("host request %d: %d", i, resp.StatusCode)
		}
	}
	if limited != 10 {
		t.Fatalf("429 count: %d", limited)
	}
}

func TestStageRejectsInvisibleCharacters(t *testing.T) {
	e := newStageEnv(t)
	t.Setenv("LIVE_REVEAL_EMAILS", e.users[0])
	for _, bad := range []string{"zero\u200bwidth", "rlo \u202eoverride", "isolate \u2066x\u2069", "bom\ufeff", "joiner\u200d", "line\u2028break", "para\u2029graph", "soft\u00adhyphen", "tab\there", "bell\a"} {
		e.want(400, 0, "POST", "/stage/clues", map[string]string{"body": bad})
	}
	// Plain accents and punctuation still pass.
	e.want(200, 0, "POST", "/stage/clues", map[string]string{"body": "Não perde um jogo, ç ã é — nunca!", "art": "aviao"})
	state := e.want(200, 0, "POST", "/stage/clues", map[string]string{"body": "outra", "art": "estrela"})
	ids := clueIDs(state)
	e.want(400, 0, "PUT", fmt.Sprintf("/stage/clues/%d", ids[1]), map[string]string{"body": "edit\u200b"})
	e.want(400, 0, "PUT", fmt.Sprintf("/stage/clues/%d", ids[1]), map[string]string{"body": "edit", "art": "nao-existe"})
}

func TestStageGuessWaitsForTheShowRow(t *testing.T) {
	e := newStageEnv(t)
	t.Setenv("LIVE_REVEAL_EMAILS", e.users[0])
	e.want(200, 0, "POST", "/stage/clues", map[string]string{"body": "uma"})
	e.want(200, 0, "POST", "/stage/start", nil)
	show := fmt.Sprintf("/stage/show/%d/guess", e.ids[0])
	count := func() (n int) {
		db.QueryRow(ctx, "select count(*) from stage_guesses where group_id=$1", e.group).Scan(&n)
		return
	}
	// A change of state is in flight (the show row is locked, like /end or /reset hold it): the guess must wait,
	// then see the new state and be refused. Before the fix it was written regardless.
	tx, err := db.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	if _, err = tx.Exec(ctx, "update stage_shows set state='revealed',reveal_at=now()+interval '5 seconds' where group_id=$1 and host=$2", e.group, e.ids[0]); err != nil {
		t.Fatal(err)
	}
	result := make(chan int, 1)
	go func() { status, _ := e.call(2, "POST", show, map[string]int64{"guess": e.ids[1]}); result <- status }()
	select {
	case status := <-result:
		t.Fatalf("the guess did not wait for the lock: %d", status)
	case <-time.After(400 * time.Millisecond):
	}
	if err = tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	if status := <-result; status != 400 || count() != 0 {
		t.Fatalf("guess after the end: status %d, stored %d", status, count())
	}
	// Same with a restart in flight.
	e.want(200, 0, "POST", "/stage/reset", nil)
	e.want(200, 0, "POST", "/stage/start", nil)
	e.want(200, 2, "POST", show, map[string]int64{"guess": e.ids[1]})
	tx2, _ := db.Begin(ctx)
	defer tx2.Rollback(ctx)
	if _, err = tx2.Exec(ctx, "update stage_shows set state='draft',shown=0,reveal_at=null where group_id=$1 and host=$2", e.group, e.ids[0]); err != nil {
		t.Fatal(err)
	}
	if _, err = tx2.Exec(ctx, "delete from stage_guesses where group_id=$1 and host=$2", e.group, e.ids[0]); err != nil {
		t.Fatal(err)
	}
	go func() { status, _ := e.call(3, "POST", show, map[string]int64{"guess": e.ids[1]}); result <- status }()
	time.Sleep(300 * time.Millisecond)
	tx2.Commit(ctx)
	if status := <-result; status != 400 || count() != 0 {
		t.Fatalf("guess after the restart: status %d, stored %d", status, count())
	}
}

// Guessers hammer the show while the host ends and restarts it: nothing may be stored once a round is closed.
func TestStageGuessRaceWithEndAndReset(t *testing.T) {
	e := newStageEnv(t)
	t.Setenv("LIVE_REVEAL_EMAILS", e.users[0])
	e.want(200, 0, "POST", "/stage/clues", map[string]string{"body": "uma"})
	show := fmt.Sprintf("/stage/show/%d/guess", e.ids[0])
	stop := make(chan struct{})
	var wg sync.WaitGroup
	for _, who := range []int{1, 2, 3} {
		wg.Add(1)
		go func(who int) {
			defer wg.Done()
			for {
				select {
				case <-stop:
					return
				default:
					e.call(who, "POST", show, map[string]int64{"guess": e.ids[(who%3)+1]})
				}
			}
		}(who)
	}
	for round := 0; round < 12; round++ {
		e.want(200, 0, "POST", "/stage/start", nil)
		time.Sleep(15 * time.Millisecond)
		e.want(200, 0, "POST", "/stage/end", nil)
		// Once /end has answered, the set of guesses is final: nothing may arrive afterwards.
		var atEnd, later int
		db.QueryRow(ctx, "select count(*) from stage_guesses where group_id=$1", e.group).Scan(&atEnd)
		time.Sleep(40 * time.Millisecond)
		db.QueryRow(ctx, "select count(*) from stage_guesses where group_id=$1", e.group).Scan(&later)
		if atEnd != later {
			t.Fatalf("round %d: %d guesses arrived after the end", round, later-atEnd)
		}
		e.want(200, 0, "POST", "/stage/reset", nil)
		time.Sleep(30 * time.Millisecond)
		var left int
		db.QueryRow(ctx, "select count(*) from stage_guesses where group_id=$1", e.group).Scan(&left)
		if left != 0 {
			t.Fatalf("round %d: %d guesses survived the restart", round, left)
		}
	}
	close(stop)
	wg.Wait()
}

func TestStageOldGuessesNeverReturn(t *testing.T) {
	e := newStageEnv(t)
	t.Setenv("LIVE_REVEAL_EMAILS", e.users[0])
	e.want(200, 0, "POST", "/stage/clues", map[string]string{"body": "uma"})
	show := fmt.Sprintf("/stage/show/%d", e.ids[0])
	e.want(200, 0, "POST", "/stage/start", nil)
	e.want(200, 2, "POST", show+"/guess", map[string]int64{"guess": e.ids[1]})
	e.want(200, 0, "POST", "/stage/end", nil)
	e.want(200, 0, "POST", "/stage/reset", nil)
	// A leftover row (as an older version could have written) is dropped when the next round starts.
	if _, err := db.Exec(ctx, "insert into stage_guesses(group_id,host,guesser,guess) values($1,$2,$3,$4)", e.group, e.ids[0], e.ids[3], e.ids[1]); err != nil {
		t.Fatal(err)
	}
	e.want(200, 0, "POST", "/stage/start", nil)
	if v := e.want(200, 2, "GET", show, nil); v["myGuess"] != nil {
		t.Fatalf("an old guess came back: %v", v)
	}
	if v := e.want(200, 3, "GET", show, nil); v["myGuess"] != nil {
		t.Fatalf("a leftover guess came back: %v", v)
	}
	if st := e.want(200, 0, "GET", "/stage", nil); st["guesses"] != float64(0) {
		t.Fatalf("host still counts old guesses: %v", st)
	}
	e.want(200, 0, "POST", "/stage/end", nil)
	if _, err := db.Exec(ctx, "update stage_shows set reveal_at=now()-interval '1 second' where group_id=$1", e.group); err != nil {
		t.Fatal(err)
	}
	if v := e.want(200, 2, "GET", show, nil); v["guesses"] != nil && len(v["guesses"].([]any)) != 0 {
		t.Fatalf("results include old guesses: %v", v)
	}
}

func TestStageArtComesOnlyFromTheGallery(t *testing.T) {
	e := newStageEnv(t)
	t.Setenv("LIVE_REVEAL_EMAILS", e.users[0])
	if len(stageArt) < 40 {
		t.Fatalf("the gallery has %d pictures", len(stageArt))
	}
	// Every key is a short plain word, so it is safe wherever it is used.
	for key := range stageArt {
		if key == "" || len(key) > 24 || strings.Trim(key, "abcdefghijklmnopqrstuvwxyz") != "" {
			t.Fatalf("odd gallery key %q", key)
		}
	}
	// Each key is accepted, stored and returned as it was sent.
	for key := range stageArt {
		state := e.want(200, 0, "POST", "/stage/clues", map[string]string{"body": "dica", "art": key})
		clues := state["clues"].([]any)
		if got := clues[len(clues)-1].(map[string]any)["art"]; got != key {
			t.Fatalf("key %q came back as %v", key, got)
		}
		e.want(200, 0, "DELETE", fmt.Sprintf("/stage/clues/%d", clueIDs(state)[len(clues)-1]), nil)
	}
	// Anything outside the gallery is a 400, on create and on edit, and nothing is stored.
	state := e.want(200, 0, "POST", "/stage/clues", map[string]string{"body": "uma", "art": "cafe"})
	id := clueIDs(state)[0]
	for _, bad := range []string{"unknown", "CAFE", "cafe ", "☕", "javascript:1", "cafe/../x", "cafe\u0000"} {
		e.want(400, 0, "POST", "/stage/clues", map[string]string{"body": "x", "art": bad})
		e.want(400, 0, "PUT", fmt.Sprintf("/stage/clues/%d", id), map[string]string{"body": "x", "art": bad})
	}
	state = e.want(200, 0, "GET", "/stage", nil)
	clues := state["clues"].([]any)
	if len(clues) != 1 || clues[0].(map[string]any)["art"] != "cafe" || clues[0].(map[string]any)["body"] != "uma" {
		t.Fatalf("a refused change was stored: %v", clues)
	}
}
