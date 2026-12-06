package app

import (
	"errors"
	"log"
	"net/http"
	"os"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
)

// Scripted sessions on a group's page. A host (an account listed in LIVE_REVEAL_EMAILS) prepares an
// ordered list of notes about their own assignment and shows them one at a time to the group.
// Everything about it answers 404 unless the server switch is on and, for host routes, the caller is listed.

const (
	stageMaxClues   = 12
	stageClueRunes  = 160
	stageSuspenseMs = 5000
	stageRateLimit  = 240 // changes per account per 10 minutes
)

func stageNormalize(s string) string { return strings.ToLower(strings.TrimSpace(s)) }

// stageAllowed lists the accounts that may host, compared after trimming and lower-casing.
func stageAllowed() []string {
	var out []string
	for _, part := range strings.Split(os.Getenv("LIVE_REVEAL_EMAILS"), ",") {
		if p := stageNormalize(part); p != "" {
			out = append(out, p)
		}
	}
	return out
}

func stageEnabled() bool { return len(stageAllowed()) > 0 }

func stageHost(user int64) bool {
	allowed := stageAllowed()
	if len(allowed) == 0 {
		return false
	}
	var username string
	if db.QueryRow(ctx, "select username from users where id=$1", user).Scan(&username) != nil {
		return false
	}
	username = stageNormalize(username)
	for _, a := range allowed {
		if a == username {
			return true
		}
	}
	return false
}

// notFound is the answer for anything the caller is not entitled to: the same one an unknown route gets.
func notFound(w http.ResponseWriter, r *http.Request) { http.NotFound(w, r) }

// stageLimited counts a change by this account and answers 429 once the allowance is used. It runs only after
// the caller is known to be entitled, so nobody else can tell that the limit exists.
func stageLimited(w http.ResponseWriter, user int64) bool {
	blocked, err := hitLimit("stage:"+strconv.FormatInt(user, 10), stageRateLimit)
	if err != nil {
		fail(w, 503, "Serviço temporariamente indisponível.")
		return true
	}
	if blocked {
		w.Header().Set("Retry-After", "600")
		fail(w, 429, "Muitas tentativas. Tente novamente mais tarde.")
	}
	return blocked
}

// hostRequest authorizes a host route. The order matters: switch, login, listing, membership and method are all
// answered with the generic 404 (no 401, 405 or 429 that would show the route exists); only then the limit and the draw.
func hostRequest(w http.ResponseWriter, r *http.Request, method string) (user, group int64, ok bool) {
	if !stageEnabled() {
		notFound(w, r)
		return 0, 0, false
	}
	user = uid(r)
	group = gid(r)
	if user == 0 || !stageHost(user) || !member(group, user) || r.Method != method {
		notFound(w, r)
		return 0, 0, false
	}
	if method != "GET" && stageLimited(w, user) {
		return 0, 0, false
	}
	var status string
	var assigned bool
	if db.QueryRow(ctx, "select g.status, exists(select 1 from results where group_id=g.id and giver=$2) from groups g where g.id=$1", group, user).Scan(&status, &assigned) != nil || status != "drawn" || !assigned {
		fail(w, 400, "O sorteio ainda não foi liberado para este grupo.")
		return 0, 0, false
	}
	return user, group, true
}

func stageText(s string, max int) (string, bool) {
	s = strings.TrimSpace(s)
	if s == "" || utf8.RuneCountInString(s) > max {
		return "", false
	}
	for _, c := range s {
		if stageInvisible(c) {
			return "", false
		}
	}
	return s, true
}

// stageInvisible is true for control characters, format characters (zero-width, direction overrides, BOM...)
// and line or paragraph separators: nothing in a note may hide or reorder what the group reads.
func stageInvisible(c rune) bool {
	return unicode.IsControl(c) || unicode.Is(unicode.Cf, c) || unicode.Is(unicode.Zl, c) || unicode.Is(unicode.Zp, c)
}

// stageArt is the gallery of illustrations a note may carry. The web app draws one picture for each key; a note
// stores only the key, so the server never keeps free-form pictures or symbols. Empty means no picture.
var stageArt = map[string]bool{
	"cafe": true, "livro": true, "viagem": true, "aviao": true, "praia": true,
	"montanha": true, "musica": true, "fone": true, "violao": true, "pet": true,
	"gato": true, "cachorro": true, "esporte": true, "bola": true,
	"bicicleta": true, "academia": true, "cozinha": true, "chocolate": true,
	"bolo": true, "sorvete": true, "vinho": true, "cerveja": true, "pizza": true,
	"restaurante": true, "games": true, "cinema": true, "serie": true,
	"camera": true, "arte": true, "pincel": true, "planta": true, "flor": true,
	"arvore": true, "moda": true, "oculos": true, "maquiagem": true,
	"tecnologia": true, "computador": true, "celular": true, "carro": true,
	"casa": true, "bebe": true, "coracao": true, "estrela": true, "presente": true,
	"neve": true, "camping": true, "barco": true, "sol": true, "lua": true,
	"foguete": true,
}

func stageArtKey(s string) (string, bool) {
	if s == "" {
		return "", true
	}
	return s, stageArt[s]
}

type stageClue struct {
	ID   int64  `json:"id"`
	Art  string `json:"art"`
	Body string `json:"body"`
}

func notifyStage(g int64) { notifyUpdate(updateEvent{Group: g, Kind: "stage"}) }

func hostState(g, host int64) (map[string]any, error) {
	state, shown, guesses := "draft", 0, 0
	err := db.QueryRow(ctx, "select state,shown,(select count(*) from stage_guesses where group_id=$1 and host=$2) from stage_shows where group_id=$1 and host=$2", g, host).Scan(&state, &shown, &guesses)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return nil, err
	}
	rows, err := db.Query(ctx, "select id,art,body from stage_clues where group_id=$1 and host=$2 order by position", g, host)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	clues := []stageClue{}
	for rows.Next() {
		var c stageClue
		if err = rows.Scan(&c.ID, &c.Art, &c.Body); err != nil {
			return nil, err
		}
		clues = append(clues, c)
	}
	return map[string]any{"state": state, "shown": shown, "clues": clues, "guesses": guesses, "maxClues": stageMaxClues, "clueLength": stageClueRunes}, rows.Err()
}

func hostRespond(w http.ResponseWriter, g, host int64) {
	out, err := hostState(g, host)
	if err != nil {
		log.Printf("stage state: %v", err)
		fail(w, 500, "Não foi possível carregar.")
		return
	}
	respond(w, out)
}

func stageGet(w http.ResponseWriter, r *http.Request) {
	user, g, ok := hostRequest(w, r, "GET")
	if ok {
		hostRespond(w, g, user)
	}
}

// editClues runs fn on the show while it is still a draft; the row lock serializes concurrent edits.
// The request body is read only after the caller is known to be entitled (parse reports whether it was valid).
func editClues(w http.ResponseWriter, r *http.Request, method string, parse func() bool, fn func(tx pgx.Tx, g, host int64) (bool, error)) {
	user, g, ok := hostRequest(w, r, method)
	if !ok {
		return
	}
	if parse != nil && !parse() {
		fail(w, 400, "Confira o texto, a ilustração e o limite de itens.")
		return
	}
	tx, err := db.Begin(ctx)
	if err != nil {
		fail(w, 500, "Não foi possível salvar.")
		return
	}
	defer tx.Rollback(ctx)
	if _, err = tx.Exec(ctx, "insert into stage_shows(group_id,host) values($1,$2) on conflict do nothing", g, user); err != nil {
		fail(w, 500, "Não foi possível salvar.")
		return
	}
	var state string
	if err = tx.QueryRow(ctx, "select state from stage_shows where group_id=$1 and host=$2 for update", g, user).Scan(&state); err != nil {
		fail(w, 500, "Não foi possível salvar.")
		return
	}
	if state != "draft" {
		fail(w, 400, "Reinicie para alterar a sequência.")
		return
	}
	valid, err := fn(tx, g, user)
	if err != nil {
		log.Printf("stage edit: %v", err)
		fail(w, 500, "Não foi possível salvar.")
		return
	}
	if !valid {
		fail(w, 400, "Confira o texto, a ilustração e o limite de itens.")
		return
	}
	if err = tx.Commit(ctx); err != nil {
		fail(w, 500, "Não foi possível salvar.")
		return
	}
	hostRespond(w, g, user)
}

type clueInput struct{ Art, Body string }

func (c *clueInput) clean() bool {
	var ok1, ok2 bool
	c.Art, ok1 = stageArtKey(c.Art)
	c.Body, ok2 = stageText(c.Body, stageClueRunes)
	return ok1 && ok2
}

func stageAddClue(w http.ResponseWriter, r *http.Request) {
	var p clueInput
	editClues(w, r, "POST", func() bool { return body(r, &p) == nil && p.clean() }, func(tx pgx.Tx, g, host int64) (bool, error) {
		var n int
		if err := tx.QueryRow(ctx, "select count(*) from stage_clues where group_id=$1 and host=$2", g, host).Scan(&n); err != nil || n >= stageMaxClues {
			return false, err
		}
		_, err := tx.Exec(ctx, "insert into stage_clues(group_id,host,position,art,body) select $1,$2,coalesce(max(position)+1,0),$3,$4 from stage_clues where group_id=$1 and host=$2", g, host, p.Art, p.Body)
		return true, err
	})
}

// stageClueRoute picks edit or delete by method; any other method falls to the edit handler, which answers 404.
func stageClueRoute(w http.ResponseWriter, r *http.Request) {
	if r.Method == "DELETE" {
		stageDeleteClue(w, r)
		return
	}
	stageEditClue(w, r)
}

func stageEditClue(w http.ResponseWriter, r *http.Request) {
	id, _ := strconv.ParseInt(r.PathValue("clue"), 10, 64)
	var p clueInput
	editClues(w, r, "PUT", func() bool { return body(r, &p) == nil && p.clean() }, func(tx pgx.Tx, g, host int64) (bool, error) {
		tag, err := tx.Exec(ctx, "update stage_clues set art=$1,body=$2 where id=$3 and group_id=$4 and host=$5", p.Art, p.Body, id, g, host)
		return err != nil || tag.RowsAffected() == 1, err
	})
}

func stageDeleteClue(w http.ResponseWriter, r *http.Request) {
	id, _ := strconv.ParseInt(r.PathValue("clue"), 10, 64)
	editClues(w, r, "DELETE", nil, func(tx pgx.Tx, g, host int64) (bool, error) {
		tag, err := tx.Exec(ctx, "delete from stage_clues where id=$1 and group_id=$2 and host=$3", id, g, host)
		if err != nil || tag.RowsAffected() != 1 {
			return false, err
		}
		// Close the gap so positions stay 0..n-1.
		_, err = tx.Exec(ctx, "update stage_clues c set position=o.rn from (select id,row_number() over (order by position)-1 rn from stage_clues where group_id=$1 and host=$2) o where c.id=o.id", g, host)
		return true, err
	})
}

func stageOrder(w http.ResponseWriter, r *http.Request) {
	var p struct {
		IDs []int64 `json:"ids"`
	}
	editClues(w, r, "POST", func() bool { return body(r, &p) == nil && len(p.IDs) <= stageMaxClues }, func(tx pgx.Tx, g, host int64) (bool, error) {
		var current int
		if err := tx.QueryRow(ctx, "select count(*) from stage_clues where group_id=$1 and host=$2 and id = any($3)", g, host, p.IDs).Scan(&current); err != nil {
			return false, err
		}
		var total int
		if err := tx.QueryRow(ctx, "select count(*) from stage_clues where group_id=$1 and host=$2", g, host).Scan(&total); err != nil {
			return false, err
		}
		seen := map[int64]bool{}
		for _, id := range p.IDs {
			seen[id] = true
		}
		// The list must be exactly the current set, without repeats.
		if current != total || len(p.IDs) != total || len(seen) != total {
			return false, nil
		}
		for i, id := range p.IDs {
			if _, err := tx.Exec(ctx, "update stage_clues set position=$1 where id=$2 and group_id=$3 and host=$4", i, id, g, host); err != nil {
				return false, err
			}
		}
		return true, nil
	})
}

// stageMove changes the show with one conditional statement, so double clicks and races stay consistent.
// With purge, guesses left over from an earlier round go away in the same transaction.
func stageMove(query string, purge bool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		user, g, ok := hostRequest(w, r, "POST")
		if !ok {
			return
		}
		tx, err := db.Begin(ctx)
		if err != nil {
			fail(w, 500, "Não foi possível atualizar.")
			return
		}
		defer tx.Rollback(ctx)
		tag, err := tx.Exec(ctx, query, g, user)
		if err == nil && purge && tag.RowsAffected() > 0 {
			_, err = tx.Exec(ctx, "delete from stage_guesses where group_id=$1 and host=$2", g, user)
		}
		if err == nil {
			err = tx.Commit(ctx)
		}
		if err != nil {
			log.Printf("stage move: %v", err)
			fail(w, 500, "Não foi possível atualizar.")
			return
		}
		if tag.RowsAffected() > 0 {
			notifyStage(g)
		}
		hostRespond(w, g, user)
	}
}

var (
	stageStart = stageMove(`update stage_shows set state='live',shown=0,reveal_at=null,updated_at=now() where group_id=$1 and host=$2 and state='draft' and exists(select 1 from stage_clues where group_id=$1 and host=$2)`, true)
	stageNext  = stageMove(`update stage_shows s set shown=shown+1,updated_at=now() where group_id=$1 and host=$2 and state='live' and shown<(select count(*) from stage_clues where group_id=s.group_id and host=s.host)`, false)
	stageBack  = stageMove(`update stage_shows set shown=shown-1,updated_at=now() where group_id=$1 and host=$2 and state='live' and shown>0`, false)
	stageEnd   = stageMove(`update stage_shows set state='revealed',reveal_at=now()+interval '5 seconds',updated_at=now() where group_id=$1 and host=$2 and state='live'`, false)
)

func stageReset(w http.ResponseWriter, r *http.Request) {
	user, g, ok := hostRequest(w, r, "POST")
	if !ok {
		return
	}
	tx, err := db.Begin(ctx)
	if err != nil {
		fail(w, 500, "Não foi possível reiniciar.")
		return
	}
	defer tx.Rollback(ctx)
	tag, err := tx.Exec(ctx, "update stage_shows set state='draft',shown=0,reveal_at=null,updated_at=now() where group_id=$1 and host=$2 and state<>'draft'", g, user)
	if err == nil && tag.RowsAffected() > 0 {
		_, err = tx.Exec(ctx, "delete from stage_guesses where group_id=$1 and host=$2", g, user)
	}
	if err == nil {
		err = tx.Commit(ctx)
	}
	if err != nil {
		log.Printf("stage reset: %v", err)
		fail(w, 500, "Não foi possível reiniciar.")
		return
	}
	if tag.RowsAffected() > 0 {
		notifyStage(g)
	}
	hostRespond(w, g, user)
}

// audience authorizes a member to watch a started show. Like the host routes, anyone else (switch off, no login,
// not a member, no started show, wrong method) gets the generic 404 before anything else is checked.
func audience(w http.ResponseWriter, r *http.Request, method string) (user, g, host int64, ok bool) {
	if !stageEnabled() {
		notFound(w, r)
		return
	}
	user = uid(r)
	g = gid(r)
	host, _ = strconv.ParseInt(r.PathValue("host"), 10, 64)
	var started bool
	if user == 0 || r.Method != method || !member(g, user) ||
		db.QueryRow(ctx, "select state<>'draft' from stage_shows where group_id=$1 and host=$2", g, host).Scan(&started) != nil || !started {
		notFound(w, r)
		return 0, 0, 0, false
	}
	if method != "GET" && stageLimited(w, user) {
		return 0, 0, 0, false
	}
	return user, g, host, true
}

// stageView is what the group may see: the notes already shown, and the name only once the countdown ends.
func stageView(w http.ResponseWriter, r *http.Request) {
	user, g, host, ok := audience(w, r, "GET")
	if !ok {
		return
	}
	var hostName, state string
	var shown, total int
	var wait float64
	if err := db.QueryRow(ctx, `select u.name,s.state,s.shown,(select count(*) from stage_clues where group_id=s.group_id and host=s.host),
		coalesce(extract(epoch from (s.reveal_at-now()))*1000,0) from stage_shows s join users u on u.id=s.host where s.group_id=$1 and s.host=$2`, g, host).Scan(&hostName, &state, &shown, &total, &wait); err != nil {
		http.NotFound(w, r)
		return
	}
	phase := "live"
	if state == "revealed" {
		phase = "revealed"
		if wait > 0 {
			phase = "suspense"
		}
	}
	rows, err := db.Query(ctx, "select id,art,body from stage_clues where group_id=$1 and host=$2 order by position limit $3", g, host, shown)
	if err != nil {
		fail(w, 500, "Não foi possível carregar.")
		return
	}
	defer rows.Close()
	clues := []stageClue{}
	for rows.Next() {
		var c stageClue
		if rows.Scan(&c.ID, &c.Art, &c.Body) == nil {
			clues = append(clues, c)
		}
	}
	out := map[string]any{"hostId": host, "hostName": hostName, "phase": phase, "clues": clues, "total": total, "mine": host == user}
	var mine *int64
	_ = db.QueryRow(ctx, "select guess from stage_guesses where group_id=$1 and host=$2 and guesser=$3", g, host, user).Scan(&mine)
	out["myGuess"] = mine
	if phase == "suspense" {
		out["revealIn"] = int(wait) + 50
	}
	if phase == "revealed" {
		var targetID int64
		var targetName string
		if db.QueryRow(ctx, "select u.id,u.name from results r join users u on u.id=r.recipient where r.group_id=$1 and r.giver=$2", g, host).Scan(&targetID, &targetName) != nil {
			fail(w, 500, "Não foi possível carregar.")
			return
		}
		out["target"] = map[string]any{"id": targetID, "name": targetName}
		gr, err := db.Query(ctx, `select a.name,b.name,s.guess=$3 from stage_guesses s join users a on a.id=s.guesser join users b on b.id=s.guess where s.group_id=$1 and s.host=$2 order by s.created_at`, g, host, targetID)
		if err == nil {
			defer gr.Close()
			list := []map[string]any{}
			for gr.Next() {
				var who, pick string
				var right bool
				if gr.Scan(&who, &pick, &right) == nil {
					list = append(list, map[string]any{"name": who, "pick": pick, "correct": right})
				}
			}
			out["guesses"] = list
		}
	}
	respond(w, out)
}

// stageGuess records (or changes) one member's guess while the show is running. It never says whether the guess is right.
func stageGuess(w http.ResponseWriter, r *http.Request) {
	user, g, host, ok := audience(w, r, "POST")
	if !ok {
		return
	}
	var p struct {
		Guess int64 `json:"guess"`
	}
	if body(r, &p) != nil || p.Guess == host || p.Guess == user || !member(g, p.Guess) {
		fail(w, 400, "Escolha outra pessoa do grupo.")
		return
	}
	if user == host {
		fail(w, 400, "Quem apresenta não palpita.")
		return
	}
	// The show row is locked while the guess is written, like every change of state: a guess either lands
	// before /end or /reset (and is judged or erased with the round) or sees the new state and is refused.
	tx, err := db.Begin(ctx)
	if err != nil {
		fail(w, 500, "Não foi possível registrar.")
		return
	}
	defer tx.Rollback(ctx)
	var state string
	if err = tx.QueryRow(ctx, "select state from stage_shows where group_id=$1 and host=$2 for update", g, host).Scan(&state); err != nil {
		fail(w, 500, "Não foi possível registrar.")
		return
	}
	if state != "live" {
		fail(w, 400, "Os palpites estão encerrados.")
		return
	}
	if _, err = tx.Exec(ctx, `insert into stage_guesses(group_id,host,guesser,guess) values($1,$2,$3,$4)
		on conflict(group_id,host,guesser) do update set guess=excluded.guess,created_at=now()`, g, host, user, p.Guess); err == nil {
		err = tx.Commit(ctx)
	}
	if err != nil {
		log.Printf("stage guess: %v", err)
		fail(w, 500, "Não foi possível registrar.")
		return
	}
	notifyStage(g)
	respond(w, map[string]bool{"ok": true})
}

// stageSummary is added to the group page only for hosts and for members of a group with a started show.
func stageSummary(g, user int64) map[string]any {
	if !stageEnabled() {
		return nil
	}
	host := false
	if stageHost(user) {
		_ = db.QueryRow(ctx, "select exists(select 1 from groups g join results r on r.group_id=g.id and r.giver=$2 where g.id=$1 and g.status='drawn')", g, user).Scan(&host)
	}
	live := []map[string]any{}
	rows, err := db.Query(ctx, "select s.host,u.name,s.state from stage_shows s join users u on u.id=s.host where s.group_id=$1 and s.state<>'draft' order by s.updated_at desc", g)
	if err == nil {
		defer rows.Close()
		for rows.Next() {
			var id int64
			var name, state string
			if rows.Scan(&id, &name, &state) == nil {
				live = append(live, map[string]any{"host": id, "name": name, "finished": state == "revealed"})
			}
		}
	}
	if !host && len(live) == 0 {
		return nil
	}
	return map[string]any{"host": host, "live": live}
}
