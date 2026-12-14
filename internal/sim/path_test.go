package sim

import (
	"fmt"
	"math"
	"testing"
	"time"

	"skygate/internal/domain"
)

func TestAirbornePositionFollowsGreatCircle(t *testing.T) {
	origin := domain.Airport{Code: "A", Lat: ptJFK.Lat, Lon: ptJFK.Lon}
	dest := domain.Airport{Code: "B", Lat: ptLHR.Lat, Lon: ptLHR.Lon}

	mid := airbornePosition(origin, dest, 0.5)
	want := interpolateGreatCircle(ptJFK, ptLHR, 0.5)
	if mid.Lat != want.Lat || mid.Lon != want.Lon {
		t.Errorf("midpoint = (%v,%v), want (%v,%v)", mid.Lat, mid.Lon, want.Lat, want.Lon)
	}

	start := airbornePosition(origin, dest, 0)
	if wantHeading := initialBearing(ptJFK, ptLHR); math.Abs(start.Heading-wantHeading) > 1e-9 {
		t.Errorf("heading at progress 0 = %v, want %v", start.Heading, wantHeading)
	}

	end := airbornePosition(origin, dest, 1)
	if math.IsNaN(end.Heading) || math.IsInf(end.Heading, 0) {
		t.Errorf("heading at progress 1 = %v, want a finite value", end.Heading)
	}
}

func TestAirbornePositionEndpointHeadingUsesEarlierPoint(t *testing.T) {
	origin := domain.Airport{Code: "A", Lat: ptJFK.Lat, Lon: ptJFK.Lon}
	dest := domain.Airport{Code: "B", Lat: ptLHR.Lat, Lon: ptLHR.Lon}

	end := airbornePosition(origin, dest, 1)
	earlier := interpolateGreatCircle(ptJFK, ptLHR, 0.999)
	if want := initialBearing(earlier, ptLHR); math.Abs(end.Heading-want) > 1e-6 {
		t.Errorf("endpoint heading = %v, want %v", end.Heading, want)
	}
}

func TestHoldDecisionIsDeterministicPerFlightID(t *testing.T) {
	first, second := holdDecision("flt_fixed"), holdDecision("flt_fixed")
	if first != second {
		t.Fatal("expected the same flight ID to always produce the same hold decision")
	}
}

func TestHoldDecisionProducesAMixOfOutcomes(t *testing.T) {
	seenHold, seenNoHold := false, false
	for i := 0; i < 200; i++ {
		if holdDecision(fmt.Sprintf("flt_%d", i)) {
			seenHold = true
		} else {
			seenNoHold = true
		}
	}
	if !seenHold || !seenNoHold {
		t.Fatalf(
			"expected a mix of holding and non-holding flights across many flights, got seenHold=%v seenNoHold=%v",
			seenHold, seenNoHold,
		)
	}
}

func TestHoldFixProgress(t *testing.T) {
	origin := domain.Airport{Code: "A", Lat: ptJFK.Lat, Lon: ptJFK.Lon}
	dest := domain.Airport{Code: "B", Lat: ptLHR.Lat, Lon: ptLHR.Lon}
	dist := greatCircleKm(ptJFK, ptLHR)
	if got, want := holdFixProgress(origin, dest), 1-holdFixKm/dist; math.Abs(got-want) > 1e-9 {
		t.Errorf("long route fix progress = %v, want %v", got, want)
	}

	near := domain.Airport{Code: "C", Lat: ptJFK.Lat, Lon: ptJFK.Lon + 1}
	if got := holdFixProgress(origin, near); got != 0.5 {
		t.Errorf("short route fix progress = %v, want the 0.5 floor", got)
	}
}

func TestHoldScaleKeepsLongRoutesAndShrinksShortOnes(t *testing.T) {
	if got := holdScale(greatCircleKm(ptJFK, ptLHR)); got != 1 {
		t.Errorf("JFK-LHR scale = %v, want 1", got)
	}
	if got := holdScale(1); got != minHoldScale {
		t.Errorf("near-zero route scale = %v, want the %v floor", got, minHoldScale)
	}
}

func TestShortRouteRacetrackStaysBetweenTheAirports(t *testing.T) {
	origin := domain.Airport{Code: "LHR", Lat: ptLHR.Lat, Lon: ptLHR.Lon}
	dest := domain.Airport{Code: "FRA", Lat: ptFRA.Lat, Lon: ptFRA.Lon}
	routeKm := greatCircleKm(ptLHR, ptFRA)
	scale := holdScale(routeKm)
	if scale >= 1 {
		t.Fatalf("LHR-FRA scale = %v, want the racetrack shrunk", scale)
	}

	atFix := airbornePosition(origin, dest, holdFixProgress(origin, dest))
	fix := latLon{atFix.Lat, atFix.Lon}
	for e := time.Duration(0); e <= holdingDuration; e += 50 * time.Millisecond {
		pos := racetrackPosition(fix, atFix.Heading, scale, e)
		p := latLon{pos.Lat, pos.Lon}
		if d := greatCircleKm(p, ptLHR); d > routeKm {
			t.Fatalf("elapsed %v: %v km from the origin, past the %v km route", e, d, routeKm)
		}
		if d := greatCircleKm(p, ptFRA); d > routeKm {
			t.Fatalf("elapsed %v: %v km from the destination, past the %v km route", e, d, routeKm)
		}
	}
}

var racetrackFix = latLon{Lat: 48, Lon: 10}

func TestRacetrackStartsAndEndsAtFix(t *testing.T) {
	const course = 123.0
	start := racetrackPosition(racetrackFix, course, 1, 0)
	end := racetrackPosition(racetrackFix, course, 1, holdingDuration)
	for name, pos := range map[string]domain.Position{"start": start, "end": end} {
		if d := greatCircleKm(racetrackFix, latLon{pos.Lat, pos.Lon}); d > 0.01 {
			t.Errorf("%s is %v km from the fix, want ~0", name, d)
		}
	}
	if math.Abs(start.Heading-course) > 1e-6 {
		t.Errorf("start heading = %v, want %v", start.Heading, course)
	}
	if start.Progress != 0 || end.Progress != 1 {
		t.Errorf("progress at start/end = %v/%v, want 0/1", start.Progress, end.Progress)
	}
}

func TestRacetrackIsContinuous(t *testing.T) {
	prev := racetrackPosition(racetrackFix, 45, 1, 0)
	for e := 10 * time.Millisecond; e <= holdingDuration; e += 10 * time.Millisecond {
		cur := racetrackPosition(racetrackFix, 45, 1, e)
		if d := greatCircleKm(latLon{prev.Lat, prev.Lon}, latLon{cur.Lat, cur.Lon}); d >= 30 {
			t.Fatalf("jump of %v km at elapsed %v", d, e)
		}
		prev = cur
	}
}

func TestRacetrackLiesToTheRightOfTheCourse(t *testing.T) {
	const course = 70.0
	c := degToRad(course)
	for e := time.Duration(0); e <= holdingDuration; e += 50 * time.Millisecond {
		pos := racetrackPosition(racetrackFix, course, 1, e)
		// Local flat-earth offset from the fix, accurate enough at these scales.
		east := degToRad(pos.Lon-racetrackFix.Lon) * earthRadiusKm * math.Cos(degToRad(racetrackFix.Lat))
		north := degToRad(pos.Lat-racetrackFix.Lat) * earthRadiusKm
		along := east*math.Sin(c) + north*math.Cos(c)
		right := east*math.Cos(c) - north*math.Sin(c)
		const tol = 15.0
		if along > holdTurnRadiusKm+tol {
			t.Fatalf("elapsed %v: along = %v km, want <= %v", e, along, holdTurnRadiusKm)
		}
		if right < -tol || right > 2*holdTurnRadiusKm+tol {
			t.Fatalf("elapsed %v: right = %v km, want within [0, %v]", e, right, 2*holdTurnRadiusKm)
		}
	}
}

func TestCancelDecisionIsDeterministic(t *testing.T) {
	for i := 0; i < 200; i++ {
		id := fmt.Sprintf("flt_det_%d", i)
		for _, delayed := range []bool{true, false} {
			first, second := cancelDecision(id, delayed), cancelDecision(id, delayed)
			if first != second {
				t.Fatalf("cancelDecision(%q, %v) changed between calls", id, delayed)
			}
		}
	}
}

func TestCancelDecisionRates(t *testing.T) {
	const n = 20000
	var delayedCount, onTimeCount int
	for i := 0; i < n; i++ {
		id := fmt.Sprintf("flt_rate_%d", i)
		if cancelDecision(id, true) {
			delayedCount++
		}
		if cancelDecision(id, false) {
			onTimeCount++
		}
	}
	if rate := float64(delayedCount) / n; rate < 0.13 || rate > 0.17 {
		t.Errorf("delayed cancel rate = %.4f, want within [0.13, 0.17]", rate)
	}
	if rate := float64(onTimeCount) / n; rate < 0.018 || rate > 0.032 {
		t.Errorf("on-time cancel rate = %.4f, want within [0.018, 0.032]", rate)
	}
}
