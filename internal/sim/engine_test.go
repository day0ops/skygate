package sim

import (
	"fmt"
	"math"
	"testing"
	"time"

	"skygate/internal/domain"
	"skygate/internal/store"
)

func TestUpdatePositionIsDeterministic(t *testing.T) {
	st := store.New()
	st.PutAirport(domain.Airport{Code: "ORI", Lat: 0, Lon: 0})
	st.PutAirport(domain.Airport{Code: "DST", Lat: 0, Lon: 10})
	e := NewEngine(st, RealClock, 1)

	f1 := domain.Flight{ID: "flt_test_position", OriginCode: "ORI", DestinationCode: "DST"}
	e.updatePosition(&f1, 0.5)
	if f1.Position == nil {
		t.Fatal("expected a position")
	}
	if math.IsNaN(f1.Position.Heading) || math.IsInf(f1.Position.Heading, 0) {
		t.Fatalf("expected a finite heading, got %v", f1.Position.Heading)
	}

	// Calling again with the same flight ID must produce the exact same
	// position - the position must be a pure function of the route and progress.
	f2 := domain.Flight{ID: "flt_test_position", OriginCode: "ORI", DestinationCode: "DST"}
	e.updatePosition(&f2, 0.5)
	if f1.Position.Lat != f2.Position.Lat || f1.Position.Lon != f2.Position.Lon || f1.Position.Heading != f2.Position.Heading {
		t.Fatalf("expected the same flight ID to produce the same position, got %+v and %+v", f1.Position, f2.Position)
	}
}

func TestAirborneDurationKeepsVelocityConstantAcrossRoutes(t *testing.T) {
	shortA := domain.Airport{Code: "LHR", Lat: ptLHR.Lat, Lon: ptLHR.Lon} // the real shortest pair in seedAirports (LHR-FRA).
	shortB := domain.Airport{Code: "FRA", Lat: ptFRA.Lat, Lon: ptFRA.Lon}
	longA := domain.Airport{Code: "SFO", Lat: ptSFO.Lat, Lon: ptSFO.Lon} // the real longest pair in seedAirports (SFO-SYD).
	longB := domain.Airport{Code: "SYD", Lat: ptSYD.Lat, Lon: ptSYD.Lon}

	shortVelocity := greatCircleKm(ptLHR, ptFRA) / airborneDurationFor(shortA, shortB).Seconds()
	longVelocity := greatCircleKm(ptSFO, ptSYD) / airborneDurationFor(longA, longB).Seconds()

	// Duration scales directly from distance, so velocity must stay constant
	// across this range with no clamp doing real work.
	if diff := math.Abs(shortVelocity - longVelocity); diff > 0.01 {
		t.Errorf(
			"expected velocity to stay constant across routes, got short=%.2f km/s long=%.2f km/s",
			shortVelocity, longVelocity,
		)
	}
}

func TestAirborneDurationCalibratedForLongestRoute(t *testing.T) {
	var sfo, syd domain.Airport
	for _, a := range seedAirports() {
		switch a.Code {
		case "SFO":
			sfo = a
		case "SYD":
			syd = a
		}
	}

	if d := airborneDurationFor(sfo, syd); d < 150*time.Second || d > 170*time.Second {
		t.Errorf("SFO-SYD duration = %v, want within [150s, 170s]", d)
	}
}

func TestAirborneDurationClampsNearZeroDistance(t *testing.T) {
	same := domain.Airport{Code: "A", Lat: 0, Lon: 0}
	tiny := domain.Airport{Code: "B", Lat: 0, Lon: 0.001} // effectively zero distance.

	if d := airborneDurationFor(same, tiny); d != minAirborneDuration {
		t.Errorf("near-zero distance duration = %v, want the clamp floor %v", d, minAirborneDuration)
	}
}

func TestEngineSpawnsAndAdvances(t *testing.T) {
	st := store.New()
	clock := NewManualClock(time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC))
	e := NewEngine(st, clock, 1)
	e.Seed()

	e.Tick()
	flights := st.ListFlights()
	if len(flights) != 1 {
		t.Fatalf("got %d flights after first tick, want 1", len(flights))
	}
	firstID := flights[0].ID
	if flights[0].Status != domain.StatusScheduled {
		t.Fatalf("got status %q, want scheduled", flights[0].Status)
	}

	// Tick each second past the scheduled and any delay window. More flights
	// spawn meanwhile; this only asserts on the original one.
	var f domain.Flight
	for i := 0; i < 40 && f.Status != domain.StatusBoarding; i++ {
		clock.Advance(time.Second)
		e.Tick()
		var ok bool
		if f, ok = st.GetFlight(firstID); !ok {
			t.Fatalf("flight %q disappeared", firstID)
		}
	}
	if f.Status != domain.StatusBoarding {
		t.Fatalf("got status %q, want boarding", f.Status)
	}
	if f.Gate == "" {
		t.Fatal("expected a gate to be assigned once boarding")
	}
}

func TestEngineSubscribeIsNotifiedOnSpawn(t *testing.T) {
	st := store.New()
	clock := NewManualClock(time.Now())
	e := NewEngine(st, clock, 2)
	e.Seed()

	var seen []domain.Flight
	e.Subscribe(func(f domain.Flight) { seen = append(seen, f) })

	e.Tick()
	if len(seen) != 1 {
		t.Fatalf("got %d notifications, want 1", len(seen))
	}
}

func TestEngineInterpolatesAirbornePosition(t *testing.T) {
	st := store.New()
	clock := NewManualClock(time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC))
	e := NewEngine(st, clock, 3)
	e.Seed()

	e.Tick() // spawn
	// Advance through scheduled, boarding, and departed to reach airborne.
	clock.Advance(scheduledDuration)
	e.Tick() // scheduled -> boarding
	clock.Advance(boardingDuration)
	e.Tick() // boarding -> departed
	clock.Advance(departedDuration)
	e.Tick() // departed -> airborne
	e.Tick() // airborne: position gets interpolated

	flights := st.ListFlights()
	var f domain.Flight
	found := false
	for _, candidate := range flights {
		if candidate.Status == domain.StatusAirborne {
			f = candidate
			found = true
			break
		}
	}
	if !found {
		t.Fatal("no airborne flight found")
	}
	if f.Position == nil {
		t.Fatal("expected a position once airborne")
	}
	if f.Position.Progress < 0 || f.Position.Progress > 1 {
		t.Fatalf("got progress %f, want between 0 and 1", f.Position.Progress)
	}

	// Halfway through the airborne window, progress should have advanced.
	origin, _ := st.GetAirport(f.OriginCode)
	dest, _ := st.GetAirport(f.DestinationCode)
	clock.Advance(airborneDurationFor(origin, dest) / 2)
	e.Tick()
	f, _ = st.GetFlight(f.ID)
	if f.Position == nil || f.Position.Progress < 0.3 {
		t.Fatalf("expected progress to have advanced, got %+v", f.Position)
	}
}

// newHoldingTestEngine returns an engine with a short ORI-DST route, an
// airborne flight whose ID is guaranteed to hold, and the time it took off.
func newHoldingTestEngine(t *testing.T) (e *Engine, f domain.Flight, t0 time.Time) {
	t.Helper()
	st := store.New()
	st.PutAirport(domain.Airport{Code: "ORI", Lat: 0, Lon: 0})
	st.PutAirport(domain.Airport{Code: "DST", Lat: 0, Lon: 10})
	st.PutAircraft(domain.Aircraft{ID: "acf_test", Status: domain.AircraftAvailable})
	t0 = time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	e = NewEngine(st, NewManualClock(t0), 1)

	// Search for a holding ID so the test is deterministic rather than lucky.
	var holdingID string
	for i := 0; i < 1000; i++ {
		if id := fmt.Sprintf("flt_search_%d", i); holdDecision(id) {
			holdingID = id
			break
		}
	}
	if holdingID == "" {
		t.Fatal("expected to find at least one flight ID that holds within 1000 tries")
	}

	f = domain.Flight{
		ID: holdingID, OriginCode: "ORI", DestinationCode: "DST", AircraftID: "acf_test", Status: domain.StatusAirborne,
	}
	st.PutFlight(f)
	e.stateSince[f.ID] = t0
	return e, f, t0
}

// holdFixOffset is how long after takeoff a flight reaches its holding fix,
// nudged forward so float truncation cannot leave it just short of the fix.
func holdFixOffset(origin, dest domain.Airport) time.Duration {
	return time.Duration(holdFixProgress(origin, dest)*float64(airborneDurationFor(origin, dest))) + time.Microsecond
}

func kmBetween(a, b *domain.Position) float64 {
	return greatCircleKm(latLon{a.Lat, a.Lon}, latLon{b.Lat, b.Lon})
}

func TestHoldingFlightPhaseContinuity(t *testing.T) {
	e, f, t0 := newHoldingTestEngine(t)
	ori, _ := e.store.GetAirport("ORI")
	dst, _ := e.store.GetAirport("DST")
	dur := airborneDurationFor(ori, dst)
	fixAt := holdFixOffset(ori, dst)
	const eps = time.Millisecond

	before, _, _ := e.advance(f, t0.Add(fixAt-eps))
	if before.Status != domain.StatusAirborne {
		t.Fatalf("just before the fix: status = %v, want airborne", before.Status)
	}
	holding, _, _ := e.advance(before, t0.Add(fixAt))
	if holding.Status != domain.StatusHolding || holding.Position == nil {
		t.Fatalf("at the fix: status = %v position = %+v, want holding with a position", holding.Status, holding.Position)
	}
	if d := kmBetween(before.Position, holding.Position); d >= 1 {
		t.Errorf("airborne to holding jumped %v km", d)
	}

	holdStart := t0.Add(fixAt)
	exitAt := holdingDuration - holdExitSlack
	lapEnd, _, _ := e.advance(holding, holdStart.Add(exitAt-eps))
	if lapEnd.Status != domain.StatusHolding {
		t.Fatalf("just before the lap ends: status = %v, want holding", lapEnd.Status)
	}
	resumed, _, _ := e.advance(lapEnd, holdStart.Add(exitAt))
	if resumed.Status != domain.StatusAirborne || resumed.Position == nil {
		t.Fatalf("after the lap: status = %v, want airborne with a position", resumed.Status)
	}
	// The exit can come up to holdExitSlack early, so allow the track flown in that time.
	scale := holdScale(greatCircleKm(airportLatLon(ori), airportLatLon(dst)))
	lapKm := scale * (2*math.Pi*holdTurnRadiusKm + 2*holdLegKm)
	if d, max := kmBetween(lapEnd.Position, resumed.Position), lapKm*holdExitSlack.Seconds()/holdingDuration.Seconds()+1; d >= max {
		t.Errorf("holding to airborne jumped %v km, want < %v", d, max)
	}

	resumeAt := holdStart.Add(exitAt)
	remaining := dur - fixAt
	nearEnd, _, _ := e.advance(resumed, resumeAt.Add(remaining-eps))
	if nearEnd.Status != domain.StatusAirborne {
		t.Fatalf("just before landing: status = %v, want airborne", nearEnd.Status)
	}
	destPos := domain.Position{Lat: dst.Lat, Lon: dst.Lon}
	if d := kmBetween(nearEnd.Position, &destPos); d >= 1 {
		t.Errorf("resumed flight is %v km from the destination just before landing", d)
	}
}

func TestHoldingFlightResumesAirborneThenLands(t *testing.T) {
	e, f, t0 := newHoldingTestEngine(t)
	ori, _ := e.store.GetAirport("ORI")
	dst, _ := e.store.GetAirport("DST")
	dur := airborneDurationFor(ori, dst)
	fixAt := holdFixOffset(ori, dst)

	steps := []struct {
		at   time.Time
		want domain.FlightStatus
	}{
		{t0.Add(fixAt), domain.StatusHolding},
		{t0.Add(fixAt + holdingDuration), domain.StatusAirborne},
		{t0.Add(dur + holdingDuration + time.Millisecond), domain.StatusLanded},
	}
	for _, s := range steps {
		updated, changed, _ := e.advance(f, s.at)
		if !changed || updated.Status != s.want {
			t.Fatalf("at %v: status = %v changed = %v, want %v", s.at.Sub(t0), updated.Status, changed, s.want)
		}
		f = updated
	}
	if f.Position != nil {
		t.Errorf("landed flight position = %+v, want nil", f.Position)
	}
}

func TestHoldExitToleratesTickJitter(t *testing.T) {
	e, f, t0 := newHoldingTestEngine(t)
	ori, _ := e.store.GetAirport("ORI")
	dst, _ := e.store.GetAirport("DST")
	holdStart := t0.Add(holdFixOffset(ori, dst))
	holding, _, _ := e.advance(f, holdStart)

	// A 1 s ticker can fire a few ms before a whole number of seconds has elapsed.
	resumed, _, _ := e.advance(holding, holdStart.Add(holdingDuration-50*time.Millisecond))
	if resumed.Status != domain.StatusAirborne {
		t.Fatalf("status = %v, want airborne once the lap is all but complete", resumed.Status)
	}
}

// holdExternally flies f to progress 0.3, then sets it holding the way the
// ops API does: status only, engine state untouched.
func holdExternally(t *testing.T, e *Engine, f domain.Flight, t0 time.Time) (held domain.Flight, holdAt time.Time) {
	t.Helper()
	ori, _ := e.store.GetAirport("ORI")
	dst, _ := e.store.GetAirport("DST")
	flownAt := t0.Add(time.Duration(0.3 * float64(airborneDurationFor(ori, dst))))
	airborne, _, _ := e.advance(f, flownAt)
	if airborne.Status != domain.StatusAirborne {
		t.Fatalf("status = %v, want airborne before the external hold", airborne.Status)
	}
	airborne.Status = domain.StatusHolding
	return airborne, flownAt.Add(time.Second)
}

func TestExternallySetHoldFliesAFullLapFromThePlane(t *testing.T) {
	e, f, t0 := newHoldingTestEngine(t)
	f, holdAt := holdExternally(t, e, f, t0)
	before := *f.Position

	entered, changed, _ := e.advance(f, holdAt)
	if !changed || entered.Status != domain.StatusHolding || entered.Position == nil {
		t.Fatalf("on entry: status = %v changed = %v, want holding with a position", entered.Status, changed)
	}
	if d := kmBetween(&before, entered.Position); d >= 1 {
		t.Errorf("hold entry jumped %v km from the plane", d)
	}
	if entered.Position.Progress != 0 {
		t.Errorf("lap progress on entry = %v, want 0", entered.Position.Progress)
	}

	lapEnd, _, _ := e.advance(entered, holdAt.Add(holdingDuration-holdExitSlack-time.Millisecond))
	if lapEnd.Status != domain.StatusHolding {
		t.Fatalf("just before the lap ends: status = %v, want holding", lapEnd.Status)
	}
	if lapEnd.Position.Progress < 0.98 {
		t.Errorf("lap progress before exit = %v, want a full lap", lapEnd.Position.Progress)
	}
}

func TestExternallySetHoldResumesFromWhereThePlaneWas(t *testing.T) {
	e, f, t0 := newHoldingTestEngine(t)
	ori, _ := e.store.GetAirport("ORI")
	dst, _ := e.store.GetAirport("DST")
	f, holdAt := holdExternally(t, e, f, t0)
	before := *f.Position

	entered, _, _ := e.advance(f, holdAt)
	exitAt := holdAt.Add(holdingDuration - holdExitSlack)
	resumed, _, _ := e.advance(entered, exitAt)
	if resumed.Status != domain.StatusAirborne || resumed.Position == nil {
		t.Fatalf("after the lap: status = %v, want airborne with a position", resumed.Status)
	}
	if d := kmBetween(&before, resumed.Position); d >= 1 {
		t.Errorf("resumed %v km from where the plane entered the hold", d)
	}

	next, _, _ := e.advance(resumed, exitAt.Add(time.Second))
	want := before.Progress + float64(time.Second)/float64(airborneDurationFor(ori, dst))
	if next.Status != domain.StatusAirborne || math.Abs(next.Position.Progress-want) > 1e-9 {
		t.Fatalf("next tick: status = %v progress = %v, want airborne at %v", next.Status, next.Position.Progress, want)
	}
}

func TestExternallyHeldGroundFlightResumesFromTheOriginAndDoesNotHoldAgain(t *testing.T) {
	e, f, t0 := newHoldingTestEngine(t)
	ori, _ := e.store.GetAirport("ORI")
	dst, _ := e.store.GetAirport("DST")
	f.Status = domain.StatusBoarding
	f, _, _ = e.advance(f, t0.Add(time.Second))

	f.Status = domain.StatusHolding
	holdAt := t0.Add(2 * time.Second)
	f, _, _ = e.advance(f, holdAt)
	if p, ok := e.held[f.ID]; !ok || p != 0 {
		t.Fatalf("held = %v, %v, want present and 0", p, ok)
	}

	resumeAt := holdAt.Add(holdingDuration - holdExitSlack)
	f, _, _ = e.advance(f, resumeAt)
	if f.Status != domain.StatusAirborne || f.Position.Progress != 0 {
		t.Fatalf("after the lap: status = %v progress = %v, want airborne at 0", f.Status, f.Position.Progress)
	}
	// holdDecision is true for this ID, but the external hold counts as its hold.
	f, _, _ = e.advance(f, resumeAt.Add(holdFixOffset(ori, dst)))
	if f.Status != domain.StatusAirborne {
		t.Fatalf("at the fix: status = %v, want airborne without a second hold", f.Status)
	}
}

func TestHeldStateIsCleanedUpOnRemoval(t *testing.T) {
	e, f, t0 := newHoldingTestEngine(t)
	ori, _ := e.store.GetAirport("ORI")
	dst, _ := e.store.GetAirport("DST")
	dur := airborneDurationFor(ori, dst)
	fixAt := holdFixOffset(ori, dst)
	clock := e.clock.(*ManualClock)
	e.nextSpawn = t0.Add(24 * time.Hour)

	clock.Advance(fixAt)
	e.Tick()
	if _, ok := e.held[f.ID]; !ok {
		t.Fatal("expected the flight to be marked held once it enters the hold")
	}
	clock.Advance(holdingDuration)
	e.Tick()
	clock.Advance(dur - fixAt + time.Millisecond)
	e.Tick()
	if got, _ := e.store.GetFlight(f.ID); got.Status != domain.StatusLanded {
		t.Fatalf("status = %v, want landed", got.Status)
	}
	clock.Advance(landedDuration)
	e.Tick()
	if _, ok := e.store.GetFlight(f.ID); ok {
		t.Fatal("expected the landed flight to be removed")
	}
	if _, ok := e.held[f.ID]; ok {
		t.Error("expected held entry to be deleted on removal")
	}
	if _, ok := e.stateSince[f.ID]; ok {
		t.Error("expected stateSince entry to be deleted on removal")
	}
	if _, ok := e.stageFor[f.ID]; ok {
		t.Error("expected stageFor entry to be deleted on removal")
	}
}

// newCancelTestEngine returns an engine holding one flight with ID id in the
// given status, whose aircraft is in flight, and the flight's start time.
func newCancelTestEngine(id string, status domain.FlightStatus, delayMinutes int) (e *Engine, f domain.Flight, t0 time.Time) {
	st := store.New()
	st.PutAirport(domain.Airport{Code: "ORI", Lat: 0, Lon: 0})
	st.PutAirport(domain.Airport{Code: "DST", Lat: 0, Lon: 10})
	st.PutAircraft(domain.Aircraft{ID: "acf_test", Status: domain.AircraftInFlight, CurrentFlightID: id})
	t0 = time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	e = NewEngine(st, NewManualClock(t0), 1)
	e.nextSpawn = t0.Add(24 * time.Hour)

	f = domain.Flight{
		ID: id, OriginCode: "ORI", DestinationCode: "DST", AircraftID: "acf_test",
		Status: status, DelayMinutes: delayMinutes,
	}
	st.PutFlight(f)
	e.stateSince[id] = t0
	return e, f, t0
}

// findCancelID searches for a flight ID that cancels for the given delayed flag.
func findCancelID(t *testing.T, delayed bool) string {
	t.Helper()
	for i := 0; i < 10000; i++ {
		id := fmt.Sprintf("flt_search_%d", i)
		if cancelDecision(id, delayed) {
			return id
		}
	}
	t.Fatalf("no cancelling flight ID found for delayed=%v", delayed)
	return ""
}

func assertCancelled(t *testing.T, e *Engine, id string) {
	t.Helper()
	got, ok := e.store.GetFlight(id)
	if !ok {
		t.Fatal("flight missing from store")
	}
	if got.Status != domain.StatusCancelled {
		t.Errorf("status = %v, want cancelled", got.Status)
	}
	if got.Position != nil {
		t.Errorf("position = %+v, want nil", got.Position)
	}
	if a, _ := e.store.GetAircraft("acf_test"); a.Status != domain.AircraftAvailable || a.CurrentFlightID != "" {
		t.Errorf("aircraft = %+v, want available and unassigned", a)
	}
}

func TestDelayedFlightCancelsInsteadOfBoarding(t *testing.T) {
	id := findCancelID(t, true)
	e, _, t0 := newCancelTestEngine(id, domain.StatusDelayed, 5)
	var notified []domain.FlightStatus
	e.Subscribe(func(f domain.Flight) { notified = append(notified, f.Status) })

	e.clock.(*ManualClock).Advance(5 * time.Second)
	e.Tick()

	assertCancelled(t, e, id)
	if want := t0.Add(5 * time.Second); !e.stateSince[id].Equal(want) {
		t.Errorf("stateSince = %v, want %v", e.stateSince[id], want)
	}
	if len(notified) != 1 || notified[0] != domain.StatusCancelled {
		t.Errorf("notified statuses = %v, want [cancelled]", notified)
	}
}

func TestSurvivingDelayedFlightBoardsAndDeparts(t *testing.T) {
	var id string
	for i := 0; i < 10000; i++ {
		c := fmt.Sprintf("flt_search_%d", i)
		if !cancelDecision(c, true) && !cancelDecision(c, false) {
			id = c
			break
		}
	}
	if id == "" {
		t.Fatal("no surviving flight ID found")
	}
	e, _, _ := newCancelTestEngine(id, domain.StatusDelayed, 5)
	clock := e.clock.(*ManualClock)

	clock.Advance(5 * time.Second)
	e.Tick()
	if got, _ := e.store.GetFlight(id); got.Status != domain.StatusBoarding {
		t.Fatalf("status = %v, want boarding", got.Status)
	}
	clock.Advance(boardingDuration)
	e.Tick()
	if got, _ := e.store.GetFlight(id); got.Status != domain.StatusDeparted {
		t.Fatalf("status = %v, want departed", got.Status)
	}
}

func TestOnTimeFlightCancelsInsteadOfDeparting(t *testing.T) {
	id := findCancelID(t, false)
	e, _, _ := newCancelTestEngine(id, domain.StatusScheduled, 0)
	clock := e.clock.(*ManualClock)

	clock.Advance(scheduledDuration)
	e.Tick()
	if got, _ := e.store.GetFlight(id); got.Status != domain.StatusBoarding {
		t.Fatalf("status = %v, want boarding", got.Status)
	}
	clock.Advance(boardingDuration)
	e.Tick()

	assertCancelled(t, e, id)
}

func TestCancelledFlightIsRemovedAfterLandedDuration(t *testing.T) {
	id := findCancelID(t, false)
	e, _, _ := newCancelTestEngine(id, domain.StatusScheduled, 0)
	clock := e.clock.(*ManualClock)
	clock.Advance(scheduledDuration)
	e.Tick()
	clock.Advance(boardingDuration)
	e.Tick()

	// A pending delay the flight never reached, as when the ops API cancels it while scheduled.
	e.delays[id] = 7

	clock.Advance(landedDuration - time.Second)
	e.Tick()
	if _, ok := e.store.GetFlight(id); !ok {
		t.Fatal("cancelled flight removed too early")
	}
	clock.Advance(time.Second)
	e.Tick()
	if _, ok := e.store.GetFlight(id); ok {
		t.Fatal("expected the cancelled flight to be removed")
	}
	if _, ok := e.stateSince[id]; ok {
		t.Error("expected stateSince entry to be deleted on removal")
	}
	if _, ok := e.delays[id]; ok {
		t.Error("expected delays entry to be deleted on removal")
	}
}

func TestSpawnedFlightsStartScheduled(t *testing.T) {
	for seed := int64(0); seed < 50; seed++ {
		st := store.New()
		e := NewEngine(st, NewManualClock(time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)), seed)
		e.Seed()
		e.Tick()
		for _, f := range st.ListFlights() {
			if f.Status != domain.StatusScheduled || f.DelayMinutes != 0 {
				t.Fatalf("seed %d: spawned status = %v delay = %d, want scheduled with no delay", seed, f.Status, f.DelayMinutes)
			}
		}
	}
}

func TestDelayedFlightTransitionsFromScheduled(t *testing.T) {
	var e *Engine
	var clock *ManualClock
	for seed := int64(0); seed < 1000 && (e == nil || len(e.delays) == 0); seed++ {
		clock = NewManualClock(time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC))
		e = NewEngine(store.New(), clock, seed)
		e.Seed()
		e.Tick()
	}
	if len(e.delays) == 0 {
		t.Fatal("no seed spawned a delayed flight within 1000 tries")
	}
	id := e.store.ListFlights()[0].ID
	delay := e.delays[id]

	var notified []domain.FlightStatus
	e.Subscribe(func(f domain.Flight) {
		if f.ID == id {
			notified = append(notified, f.Status)
		}
	})

	clock.Advance(scheduledDuration - time.Second)
	e.Tick()
	if got, _ := e.store.GetFlight(id); got.Status != domain.StatusScheduled {
		t.Fatalf("before the scheduled phase ends: status = %v, want scheduled", got.Status)
	}
	clock.Advance(time.Second)
	e.Tick()
	got, _ := e.store.GetFlight(id)
	if got.Status != domain.StatusDelayed || got.DelayMinutes != delay {
		t.Fatalf("after the scheduled phase: status = %v delay = %d, want delayed with delay %d", got.Status, got.DelayMinutes, delay)
	}
	if len(notified) != 1 || notified[0] != domain.StatusDelayed {
		t.Errorf("notified statuses = %v, want [delayed]", notified)
	}

	clock.Advance(time.Duration(delay) * time.Second)
	e.Tick()
	if got, _ := e.store.GetFlight(id); got.Status != domain.StatusBoarding && got.Status != domain.StatusCancelled {
		t.Fatalf("after the delay: status = %v, want boarding or cancelled", got.Status)
	}
}

// delayExternally ticks a scheduled flight once so the engine tracks it, then
// sets it delayed the way the ops API does: status only, no delay minutes.
func delayExternally(t *testing.T, pending int) (e *Engine, id string, delayedAt time.Time) {
	t.Helper()
	id = "flt_external_delay"
	e, f, t0 := newCancelTestEngine(id, domain.StatusScheduled, 0)
	if pending > 0 {
		e.delays[id] = pending
	}
	f, _, _ = e.advance(f, t0.Add(time.Second))
	f.Status = domain.StatusDelayed
	e.store.PutFlight(f)
	delayedAt = t0.Add(2 * time.Second)
	e.clock.(*ManualClock).Advance(2 * time.Second)
	e.Tick()
	return e, id, delayedAt
}

func TestExternallySetDelayedFlightWaitsOutItsDelay(t *testing.T) {
	e, id, delayedAt := delayExternally(t, 0)
	got, _ := e.store.GetFlight(id)
	if got.Status != domain.StatusDelayed || got.DelayMinutes < 5 || got.DelayMinutes > 29 {
		t.Fatalf("status = %v delay = %d, want delayed with a delay in [5, 29]", got.Status, got.DelayMinutes)
	}
	delay := time.Duration(got.DelayMinutes) * time.Second

	clock := e.clock.(*ManualClock)
	clock.Advance(delay - time.Millisecond)
	e.Tick()
	if got, _ := e.store.GetFlight(id); got.Status != domain.StatusDelayed {
		t.Fatalf("%v into the delay: status = %v, want delayed", clock.Now().Sub(delayedAt), got.Status)
	}
	clock.Advance(time.Millisecond)
	e.Tick()
	if got, _ := e.store.GetFlight(id); got.Status != domain.StatusBoarding && got.Status != domain.StatusCancelled {
		t.Fatalf("after the delay: status = %v, want boarding or cancelled", got.Status)
	}
}

func TestExternallySetDelayedFlightUsesItsPendingDelay(t *testing.T) {
	e, id, _ := delayExternally(t, 17)
	if got, _ := e.store.GetFlight(id); got.DelayMinutes != 17 {
		t.Errorf("delay = %d, want the pending 17", got.DelayMinutes)
	}
	if _, ok := e.delays[id]; ok {
		t.Error("expected the pending delay to be consumed")
	}
}

// setExternally ticks a scheduled flight once so the engine tracks it, then
// stores status the way the ops API does.
func setExternally(t *testing.T, id string, status domain.FlightStatus) (e *Engine, clock *ManualClock) {
	t.Helper()
	e, _, _ = newCancelTestEngine(id, domain.StatusScheduled, 0)
	clock = e.clock.(*ManualClock)
	clock.Advance(time.Second)
	e.Tick()
	f, _ := e.store.GetFlight(id)
	f.Status = status
	e.store.PutFlight(f)
	return e, clock
}

func TestExternalCancelIsNotifiedOnce(t *testing.T) {
	e, clock := setExternally(t, "flt_external_cancel", domain.StatusCancelled)
	var notified []domain.FlightStatus
	e.Subscribe(func(f domain.Flight) { notified = append(notified, f.Status) })

	for i := 0; i < 3; i++ {
		clock.Advance(time.Second)
		e.Tick()
	}
	if len(notified) != 1 || notified[0] != domain.StatusCancelled {
		t.Errorf("notified statuses = %v, want [cancelled]", notified)
	}
}

func TestExternalTerminalStatusReleasesItsAircraft(t *testing.T) {
	for _, status := range []domain.FlightStatus{domain.StatusCancelled, domain.StatusLanded} {
		e, clock := setExternally(t, "flt_external_end", status)
		clock.Advance(time.Second)
		e.Tick()
		if a, _ := e.store.GetAircraft("acf_test"); a.Status != domain.AircraftAvailable || a.CurrentFlightID != "" {
			t.Errorf("%v: aircraft = %+v, want available and unassigned", status, a)
		}
	}
}

func TestExternalTerminalStatusKeepsAReassignedAircraft(t *testing.T) {
	e, clock := setExternally(t, "flt_external_end", domain.StatusCancelled)
	reassigned := domain.Aircraft{ID: "acf_test", Status: domain.AircraftInFlight, CurrentFlightID: "flt_other"}
	e.store.PutAircraft(reassigned)
	clock.Advance(time.Second)
	e.Tick()
	if a, _ := e.store.GetAircraft("acf_test"); a != reassigned {
		t.Errorf("aircraft = %+v, want it left with %+v", a, reassigned)
	}
}

func TestDelayedFlightWithoutADelayGetsOneOnFirstSight(t *testing.T) {
	// As when POST /v1/flights is followed by PATCH delayed before the next tick.
	e, _, _ := newCancelTestEngine("flt_first_sight", domain.StatusDelayed, 0)
	clock := e.clock.(*ManualClock)
	clock.Advance(time.Second)
	e.Tick()
	got, _ := e.store.GetFlight("flt_first_sight")
	if got.Status != domain.StatusDelayed || got.DelayMinutes < 5 || got.DelayMinutes > 29 {
		t.Fatalf("status = %v delay = %d, want delayed with a delay in [5, 29]", got.Status, got.DelayMinutes)
	}
}

func TestExternalRewindToTheGroundForgetsTheHold(t *testing.T) {
	e, f, t0 := newHoldingTestEngine(t)
	f, holdAt := holdExternally(t, e, f, t0)
	f, _, _ = e.advance(f, holdAt)

	f.Status = domain.StatusScheduled
	e.advance(f, holdAt.Add(time.Second))
	if _, ok := e.held[f.ID]; ok {
		t.Error("expected the hold entry to be dropped once the flight is back on the ground")
	}
}
