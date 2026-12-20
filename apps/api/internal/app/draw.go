package app

import (
	"crypto/rand"
	"errors"
	"fmt"
	"log"
	"math/big"
	"net/http"
	"sort"
	"time"

	"github.com/jackc/pgx/v5"
)

var errTooFew = errors.New("São necessários pelo menos três participantes.")

var errNoMatch = errors.New("Não há combinação possível. Ajuste as famílias ou participantes.")

func makeDraw(tx pgx.Tx, g int64) error {
	rows, e := tx.Query(ctx, "select user_id,family from members where group_id=$1 order by user_id", g)
	if e != nil {
		return e
	}
	type m struct {
		id int64
		f  string
	}
	a := []m{}
	for rows.Next() {
		var x m
		rows.Scan(&x.id, &x.f)
		a = append(a, x)
	}
	rows.Close()
	if len(a) < 3 {
		return errTooFew
	}
	ids := make([]int64, len(a))
	fams := make([]string, len(a))
	for i, x := range a {
		ids[i], fams[i] = x.id, x.f
	}
	order, err := drawCycle(fams, cryptoIntn)
	if err != nil {
		return err
	}
	// Single circle: each person gives to the next one, the last gives to the first.
	for k := range order {
		giver, recipient := ids[order[k]], ids[order[(k+1)%len(order)]]
		if _, e = tx.Exec(ctx, "insert into results(group_id,giver,recipient) values($1,$2,$3)", g, giver, recipient); e != nil {
			return e
		}
	}
	_, e = tx.Exec(ctx, "update groups set status='drawn',scheduled_at=null where id=$1", g)
	return e
}

func runDraw(g int64, user int64, scheduled bool) error {
	tx, e := db.Begin(ctx)
	if e != nil {
		return e
	}
	defer tx.Rollback(ctx)
	var status string
	var ownerID int64
	var due bool
	e = tx.QueryRow(ctx, "select status,owner_id,coalesce(scheduled_at<=now(),false) from groups where id=$1 for update", g).Scan(&status, &ownerID, &due)
	if e != nil {
		return errors.New("Grupo não encontrado.")
	}
	if scheduled {
		if status != "open" || !due {
			return errors.New("Agendamento indisponível.")
		}
	} else if ownerID != user || (status != "open" && status != "needs_adjustment") {
		return errors.New("Sorteio indisponível.")
	}
	e = makeDraw(tx, g)
	if e != nil {
		if scheduled && (errors.Is(e, errTooFew) || errors.Is(e, errNoMatch)) {
			if _, updateErr := tx.Exec(ctx, "update groups set status='needs_adjustment',scheduled_at=null where id=$1", g); updateErr == nil {
				_ = tx.Commit(ctx)
			}
		}
		return e
	}
	return tx.Commit(ctx)
}

func drawHandler(w http.ResponseWriter, r *http.Request) {
	u := require(w, r)
	if u == 0 {
		return
	}
	if e := runDraw(gid(r), u, false); e != nil {
		if errors.Is(e, errTooFew) || errors.Is(e, errNoMatch) || e.Error() == "Sorteio indisponível." || e.Error() == "Grupo não encontrado." {
			fail(w, 400, e.Error())
		} else {
			log.Printf("draw failed: %v", e)
			fail(w, 500, "Não foi possível realizar o sorteio.")
		}
		return
	}
	respond(w, map[string]bool{"ok": true})
}

func schedule(w http.ResponseWriter, r *http.Request) {
	u := require(w, r)
	if u == 0 {
		return
	}
	g := gid(r)
	if !owner(g, u) {
		fail(w, 403, "Apenas o organizador pode agendar.")
		return
	}
	var p struct {
		At *time.Time `json:"at"`
	}
	if body(r, &p) != nil || (p.At != nil && !p.At.After(time.Now().Add(time.Minute))) {
		fail(w, 400, "Escolha um horário futuro.")
		return
	}
	tag, e := db.Exec(ctx, "update groups set scheduled_at=$1,status='open' where id=$2 and status in ('open','needs_adjustment') and (scheduled_at is null or scheduled_at>now())", p.At, g)
	if e != nil || tag.RowsAffected() == 0 {
		fail(w, 400, "Não foi possível alterar o agendamento.")
		return
	}
	respond(w, map[string]bool{"ok": true})
}

func processScheduled() {
	rows, e := db.Query(ctx, "select id from groups where status='open' and scheduled_at<=now() limit 100")
	if e != nil {
		log.Print(e)
		return
	}
	ids := []int64{}
	for rows.Next() {
		var id int64
		rows.Scan(&id)
		ids = append(ids, id)
	}
	rows.Close()
	for _, id := range ids {
		e := runDraw(id, 0, true)
		if e != nil {
			log.Printf("scheduled draw %d: %v", id, e)
		}
		if e == nil || errors.Is(e, errTooFew) || errors.Is(e, errNoMatch) {
			notifyUpdate(updateEvent{Group: id, Kind: "group"})
		}
	}
}

func cryptoIntn(n int) (int, error) {
	v, err := rand.Int(rand.Reader, big.NewInt(int64(n)))
	if err != nil {
		return 0, err
	}
	return int(v.Int64()), nil
}

// drawCycle returns a random order of the participants that forms one single
// circle (no pairs giving to each other) in which nobody gives to someone of
// the same family, including the last person giving to the first.
func drawCycle(fams []string, intn func(int) (int, error)) ([]int, error) {
	n := len(fams)
	if n < 3 {
		return nil, errTooFew
	}
	ok := func(i, j int) bool { return fams[i] == "" || fams[i] != fams[j] }
	perm := make([]int, n)
	for i := range perm {
		perm[i] = i
	}
	shuffle := func(s []int) error {
		for i := len(s) - 1; i > 0; i-- {
			j, err := intn(i + 1)
			if err != nil {
				return err
			}
			s[i], s[j] = s[j], s[i]
		}
		return nil
	}
	// Fast path: random circles usually satisfy the family rule.
	for try := 0; try < 200; try++ {
		if err := shuffle(perm); err != nil {
			return nil, err
		}
		good := true
		for k := 0; k < n && good; k++ {
			good = ok(perm[k], perm[(k+1)%n])
		}
		if good {
			return append([]int(nil), perm...), nil
		}
	}
	// Exact construction for tight family constraints. A circle exists only if
	// no family holds more than half of the group.
	groups := map[string][]int{}
	keys := []string{}
	for i, f := range fams {
		k := f
		if k == "" {
			k = fmt.Sprintf("\x00solo-%d", i) // people without a family are their own group
		}
		if _, seen := groups[k]; !seen {
			keys = append(keys, k)
		}
		groups[k] = append(groups[k], i)
	}
	for _, k := range keys {
		if len(groups[k]) > n/2 {
			return nil, errNoMatch
		}
	}
	for try := 0; try < 50; try++ {
		gs := make([][]int, 0, len(keys))
		for _, k := range keys {
			members := append([]int(nil), groups[k]...)
			if err := shuffle(members); err != nil {
				return nil, err
			}
			gs = append(gs, members)
		}
		for x := len(gs) - 1; x > 0; x-- { // random tie order between groups
			y, err := intn(x + 1)
			if err != nil {
				return nil, err
			}
			gs[x], gs[y] = gs[y], gs[x]
		}
		sort.SliceStable(gs, func(x, y int) bool { return len(gs[x]) > len(gs[y]) })
		sorted := make([]int, 0, n)
		for _, g := range gs {
			sorted = append(sorted, g...)
		}
		// Fill even seats first, then odd seats: members of one family (at most
		// half of the group) never end up side by side.
		order := make([]int, n)
		seat := 0
		for _, person := range sorted {
			order[seat] = person
			if seat += 2; seat >= n {
				seat = 1
			}
		}
		shift, err := intn(n)
		if err != nil {
			return nil, err
		}
		rotated := append(append([]int(nil), order[shift:]...), order[:shift]...)
		good := true
		for k := 0; k < n && good; k++ {
			good = ok(rotated[k], rotated[(k+1)%n])
		}
		if good {
			return rotated, nil
		}
	}
	return nil, errNoMatch
}
