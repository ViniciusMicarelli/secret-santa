package app

import (
	"errors"
	"math/rand"
	"testing"
)

func checkCycle(t *testing.T, fams []string, order []int) {
	t.Helper()
	n := len(fams)
	if len(order) != n {
		t.Fatalf("len %d want %d", len(order), n)
	}
	seen := map[int]bool{}
	for k, i := range order {
		if seen[i] {
			t.Fatalf("repeated %d", i)
		}
		seen[i] = true
		j := order[(k+1)%n]
		if fams[i] != "" && fams[i] == fams[j] {
			t.Fatalf("same family %d->%d", i, j)
		}
	}
}

func TestDrawCycleNoMutualPairs(t *testing.T) {
	r := rand.New(rand.NewSource(1))
	intn := func(n int) (int, error) { return r.Intn(n), nil }
	for _, n := range []int{3, 4, 11, 30} {
		fams := make([]string, n)
		for run := 0; run < 500; run++ {
			order, err := drawCycle(fams, intn)
			if err != nil {
				t.Fatal(err)
			}
			checkCycle(t, fams, order)
			// one single circle => giver of i's recipient is never i's own recipient
			to := map[int]int{}
			for k, i := range order {
				to[i] = order[(k+1)%n]
			}
			for i, j := range to {
				if to[j] == i {
					t.Fatalf("n=%d mutual pair %d<->%d", n, i, j)
				}
			}
		}
	}
}

func TestDrawCycleFamilies(t *testing.T) {
	r := rand.New(rand.NewSource(2))
	intn := func(n int) (int, error) { return r.Intn(n), nil }
	fams := []string{"a", "a", "a", "b", "b", "b", "", "c", "c", "", "d"}
	for run := 0; run < 300; run++ {
		order, err := drawCycle(fams, intn)
		if err != nil {
			t.Fatal(err)
		}
		checkCycle(t, fams, order)
	}
	tight := []string{"a", "a", "a", "b", "b", "b"}
	order, err := drawCycle(tight, intn)
	if err != nil {
		t.Fatal(err)
	}
	checkCycle(t, tight, order)
	if _, err := drawCycle([]string{"a", "a", "a", "b"}, intn); !errors.Is(err, errNoMatch) {
		t.Fatalf("want errNoMatch, got %v", err)
	}
}
