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

func TestDrawCycleTightFeasibleFamilies(t *testing.T) {
	r := rand.New(rand.NewSource(3))
	intn := func(n int) (int, error) { return r.Intn(n), nil }
	for _, c := range [][2]int{{30, 12}, {30, 14}, {30, 15}, {20, 10}, {40, 20}, {60, 30}, {100, 50}, {7, 3}, {3, 1}} {
		n, big := c[0], c[1]
		fams := make([]string, n)
		for i := 0; i < big; i++ {
			fams[i] = "big"
		}
		for run := 0; run < 100; run++ {
			order, err := drawCycle(fams, intn)
			if err != nil {
				t.Fatalf("n=%d family=%d: %v", n, big, err)
			}
			checkCycle(t, fams, order)
		}
	}
	// two families of exactly half, and odd groups with a family just over half
	half := []string{"a", "a", "a", "b", "b", "b"}
	for run := 0; run < 100; run++ {
		order, err := drawCycle(half, intn)
		if err != nil {
			t.Fatal(err)
		}
		checkCycle(t, half, order)
	}
	if _, err := drawCycle([]string{"a", "a", "a", "a", "", "", ""}, intn); !errors.Is(err, errNoMatch) {
		t.Fatalf("want errNoMatch, got %v", err)
	}
}

func TestDrawCycleRandomFamilies(t *testing.T) {
	r := rand.New(rand.NewSource(4))
	intn := func(n int) (int, error) { return r.Intn(n), nil }
	for run := 0; run < 5000; run++ {
		n := 3 + r.Intn(40)
		fams := make([]string, n)
		count := map[string]int{}
		for i := range fams {
			if r.Intn(3) > 0 {
				fams[i] = string(rune('a' + r.Intn(1+r.Intn(5))))
				count[fams[i]]++
			}
		}
		feasible := true
		for _, c := range count {
			if c > n/2 {
				feasible = false
			}
		}
		order, err := drawCycle(fams, intn)
		if feasible != (err == nil) {
			t.Fatalf("fams=%v feasible=%v err=%v", fams, feasible, err)
		}
		if err == nil {
			checkCycle(t, fams, order)
		}
	}
}
