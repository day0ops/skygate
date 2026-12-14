package sim

import (
	"context"
	"fmt"
	"math/rand"
	"sync"
	"time"

	"skygate/internal/domain"
	"skygate/internal/store"
)

// Lifecycle stage durations, compressed so a full scheduled->landed cycle
// takes roughly a minute - enough to be visibly dynamic in a live demo.
const (
	scheduledDuration = 10 * time.Second
	boardingDuration  = 8 * time.Second
	departedDuration  = 4 * time.Second
	landedDuration    = 8 * time.Second

	// Airborne duration scales with actual distance at a constant velocity,
	// so every route visually moves at the same speed regardless of how far
	// apart the airports are. The floor only keeps near-zero distances
	// from producing an instant flight. Real distances in
	// seedAirports range from 655 km (LHR-FRA) to 11,940 km (SFO-SYD),
	// roughly 9 s to 160 s at this velocity.
	airborneVelocityKmPerSec = 75.0
	minAirborneDuration      = 5 * time.Second

	maxActiveFlights = 12
	spawnInterval    = 6 * time.Second
	delayChance      = 0.2
)

// airborneDurationFor computes flight duration from the actual distance
// between origin and dest at airborneVelocityKmPerSec, with a floor of
// minAirborneDuration for near-zero distances.
func airborneDurationFor(origin, dest domain.Airport) time.Duration {
	dist := greatCircleKm(airportLatLon(origin), airportLatLon(dest))
	d := time.Duration(dist / airborneVelocityKmPerSec * float64(time.Second))
	if d < minAirborneDuration {
		return minAirborneDuration
	}
	return d
}

// Engine advances the simulated flight world forward in time and notifies
// subscribers whenever a flight is created or changes.
type Engine struct {
	store *store.Store
	clock Clock
	rng   *rand.Rand

	mu         sync.Mutex
	stateSince map[string]time.Time
	stageFor   map[string]domain.FlightStatus // status each stateSince clock was started for
	held       map[string]float64             // route progress where a flight entered its hold; it resumes there
	delays     map[string]int                 // delay announced when a flight's scheduled phase ends
	nextSpawn  time.Time

	listenersMu sync.RWMutex
	listeners   []func(domain.Flight)
}

// NewEngine builds an Engine backed by st, using clock for all timing
// decisions so tests can drive it deterministically.
func NewEngine(st *store.Store, clock Clock, seed int64) *Engine {
	return &Engine{
		store:      st,
		clock:      clock,
		rng:        rand.New(rand.NewSource(seed)),
		stateSince: make(map[string]time.Time),
		stageFor:   make(map[string]domain.FlightStatus),
		held:       make(map[string]float64),
		delays:     make(map[string]int),
	}
}

// Seed populates the store with the fixed airports/aircraft pool. Call once
// at startup before the first Tick.
func (e *Engine) Seed() {
	for _, a := range seedAirports() {
		e.store.PutAirport(a)
	}
	for _, a := range seedAircraft() {
		e.store.PutAircraft(a)
	}
	e.nextSpawn = e.clock.Now()
}

// Subscribe registers fn to be called whenever a flight is created or
// changes state. fn is called synchronously from Tick while e.mu is held,
// so it must not block and must not call back into the Engine (Tick,
// Seed, Subscribe) or it will deadlock on the non-reentrant mutex.
func (e *Engine) Subscribe(fn func(domain.Flight)) {
	e.listenersMu.Lock()
	defer e.listenersMu.Unlock()
	e.listeners = append(e.listeners, fn)
}

func (e *Engine) notify(f domain.Flight) {
	e.listenersMu.RLock()
	defer e.listenersMu.RUnlock()
	for _, fn := range e.listeners {
		fn(f)
	}
}

// Tick advances the simulation by one step: it may spawn a new flight and
// advances every in-progress flight's lifecycle based on elapsed time.
func (e *Engine) Tick() {
	e.mu.Lock()
	defer e.mu.Unlock()

	now := e.clock.Now()
	if !now.Before(e.nextSpawn) {
		e.spawnFlight(now)
		e.nextSpawn = now.Add(spawnInterval)
	}

	for _, f := range e.store.ListFlights() {
		updated, changed, remove := e.advance(f, now)
		if remove {
			e.store.DeleteFlight(updated.ID)
			e.forget(updated.ID)
			continue
		}
		if changed {
			e.store.PutFlight(updated)
			e.notify(updated)
		}
	}
}

// forget drops all per-flight engine state for a removed flight.
func (e *Engine) forget(id string) {
	delete(e.stateSince, id)
	delete(e.stageFor, id)
	delete(e.held, id)
	delete(e.delays, id)
}

// Run calls Tick every interval until ctx is cancelled.
func (e *Engine) Run(ctx context.Context, interval time.Duration) {
	t := time.NewTicker(interval)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			e.Tick()
		}
	}
}

func (e *Engine) spawnFlight(now time.Time) {
	active := 0
	for _, f := range e.store.ListFlights() {
		if f.Status != domain.StatusLanded && f.Status != domain.StatusCancelled {
			active++
		}
	}
	if active >= maxActiveFlights {
		return
	}

	airports := e.store.ListAirports()
	if len(airports) < 2 {
		return
	}
	origin := airports[e.rng.Intn(len(airports))]
	dest := origin
	for dest.Code == origin.Code {
		dest = airports[e.rng.Intn(len(airports))]
	}

	aircraft, ok := e.availableAircraft()
	if !ok {
		return
	}

	// Every flight spawns scheduled so clients see the transition into delayed.
	delay := 0
	if e.rng.Float64() < delayChance {
		delay = e.rollDelay()
	}

	f := domain.Flight{
		ID:                 domain.NewID("flt"),
		FlightNumber:       fmt.Sprintf("SK%d", 1000+e.rng.Intn(9000)),
		OriginCode:         origin.Code,
		DestinationCode:    dest.Code,
		AircraftID:         aircraft.ID,
		Status:             domain.StatusScheduled,
		ScheduledDeparture: now.Add(scheduledDuration + boardingDuration),
		ScheduledArrival: now.Add(
			scheduledDuration + boardingDuration + departedDuration + airborneDurationFor(origin, dest),
		),
	}

	aircraft.Status = domain.AircraftInFlight
	aircraft.CurrentFlightID = f.ID
	e.store.PutAircraft(aircraft)

	e.store.PutFlight(f)
	e.stateSince[f.ID] = now
	if delay > 0 {
		e.delays[f.ID] = delay
	}
	e.notify(f)
}

// rollDelay returns a random DelayMinutes value; the engine waits it out in seconds.
func (e *Engine) rollDelay() int {
	return 5 + e.rng.Intn(25)
}

func (e *Engine) availableAircraft() (domain.Aircraft, bool) {
	for _, a := range e.store.ListAircraft() {
		if a.Status == domain.AircraftAvailable {
			return a, true
		}
	}
	return domain.Aircraft{}, false
}

// advance returns f transitioned forward if it has spent long enough in its
// current status. changed reports whether f was mutated; remove reports
// whether the flight should be deleted from the store (its demo lifecycle
// is complete).
func (e *Engine) advance(f domain.Flight, now time.Time) (updated domain.Flight, changed bool, remove bool) {
	// The ops API changes status in the store without telling the engine.
	// Such transitions are reported as changed so subscribers see them.
	stage, tracked := e.stageFor[f.ID]
	external := tracked && stage != f.Status
	if external {
		e.enterExternally(f, stage, now)
	}
	updated, changed, remove = e.step(f, now)
	e.stageFor[f.ID] = updated.Status
	return updated, changed || external, remove
}

// enterExternally restarts f's stage clock for a status set outside the
// engine. A hold is anchored at the plane's current route progress, a flight
// back on the ground forgets its hold, and a landed or cancelled flight
// releases its aircraft.
func (e *Engine) enterExternally(f domain.Flight, from domain.FlightStatus, now time.Time) {
	e.stateSince[f.ID] = now
	switch f.Status {
	case domain.StatusHolding:
		progress := 0.0
		if from == domain.StatusAirborne && f.Position != nil {
			progress = f.Position.Progress
		}
		e.held[f.ID] = progress
	case domain.StatusAirborne:
		// Keeps any hold entry, so a flight that held resumes from it.
	case domain.StatusLanded, domain.StatusCancelled:
		delete(e.held, f.ID)
		// The aircraft may already fly another flight if this one ended earlier.
		if a, ok := e.store.GetAircraft(f.AircraftID); ok && a.CurrentFlightID == f.ID {
			e.releaseAircraft(f.AircraftID)
		}
	default:
		delete(e.held, f.ID)
	}
}

// step advances f within its current stage; see advance.
func (e *Engine) step(f domain.Flight, now time.Time) (updated domain.Flight, changed bool, remove bool) {
	since, ok := e.stateSince[f.ID]
	if !ok {
		since = now
		e.stateSince[f.ID] = since
	}
	elapsed := now.Sub(since)

	switch f.Status {
	case domain.StatusDelayed:
		// A flight delayed through the ops API arrives without a delay.
		if f.DelayMinutes == 0 {
			delay, ok := e.delays[f.ID]
			if ok {
				delete(e.delays, f.ID)
			} else {
				delay = e.rollDelay()
			}
			f.DelayMinutes = delay
			e.stateSince[f.ID] = now
			return f, true, false
		}
		// Delay minutes are compressed to seconds, like every other stage.
		if elapsed >= time.Duration(f.DelayMinutes)*time.Second {
			if cancelDecision(f.ID, true) {
				return e.cancel(f, now), true, false
			}
			f.Status = domain.StatusBoarding
			f.Gate = e.randomGate()
			f.DelayMinutes = 0
			e.stateSince[f.ID] = now
			return f, true, false
		}
	case domain.StatusScheduled:
		if elapsed >= scheduledDuration {
			if delay, ok := e.delays[f.ID]; ok {
				delete(e.delays, f.ID)
				f.Status = domain.StatusDelayed
				f.DelayMinutes = delay
				e.stateSince[f.ID] = now
				return f, true, false
			}
			f.Status = domain.StatusBoarding
			f.Gate = e.randomGate()
			e.stateSince[f.ID] = now
			return f, true, false
		}
	case domain.StatusBoarding:
		if elapsed >= boardingDuration {
			// A delayed flight that got here survived a roll of at least
			// cancelChanceDelayed, so it can never fall under the lower on-time
			// threshold: delayed flights cancel only at their delay exit.
			if cancelDecision(f.ID, false) {
				return e.cancel(f, now), true, false
			}
			f.Status = domain.StatusDeparted
			e.stateSince[f.ID] = now
			return f, true, false
		}
	case domain.StatusDeparted:
		if elapsed >= departedDuration {
			f.Status = domain.StatusAirborne
			e.stateSince[f.ID] = now
			return f, true, false
		}
	case domain.StatusAirborne:
		origin, _ := e.store.GetAirport(f.OriginCode)
		dest, _ := e.store.GetAirport(f.DestinationCode)
		fixProgress := holdFixProgress(origin, dest)

		// A flight that already held resumes where the hold interrupted it.
		start, held := e.held[f.ID]
		progress := start + float64(elapsed)/float64(airborneDurationFor(origin, dest))

		holds := holdDecision(f.ID) && !held
		limit := 1.0
		if holds {
			limit = fixProgress
		}

		switch {
		case progress >= limit && holds:
			f.Status = domain.StatusHolding
			e.held[f.ID] = fixProgress
			e.stateSince[f.ID] = now
			e.updateHoldingPosition(&f, 0)
		case progress >= limit:
			f.Status = domain.StatusLanded
			f.Position = nil
			e.releaseAircraft(f.AircraftID)
			e.stateSince[f.ID] = now
		default:
			e.updatePosition(&f, progress)
		}
		return f, true, false
	case domain.StatusHolding:
		if elapsed >= holdingDuration-holdExitSlack {
			f.Status = domain.StatusAirborne
			e.stateSince[f.ID] = now
			e.updatePosition(&f, e.holdEntry(f))
			return f, true, false
		}
		e.updateHoldingPosition(&f, elapsed)
		return f, true, false
	case domain.StatusLanded, domain.StatusCancelled:
		if elapsed >= landedDuration {
			return f, false, true
		}
	}
	return f, false, false
}

// cancel returns f as cancelled, freeing its aircraft. Like a landed flight
// it lingers for landedDuration before removal.
func (e *Engine) cancel(f domain.Flight, now time.Time) domain.Flight {
	f.Status = domain.StatusCancelled
	f.Position = nil
	e.releaseAircraft(f.AircraftID)
	e.stateSince[f.ID] = now
	return f
}

func (e *Engine) randomGate() string {
	return fmt.Sprintf("%c%d", 'A'+e.rng.Intn(6), 1+e.rng.Intn(9))
}

func (e *Engine) releaseAircraft(id string) {
	a, ok := e.store.GetAircraft(id)
	if !ok {
		return
	}
	a.Status = domain.AircraftAvailable
	a.CurrentFlightID = ""
	e.store.PutAircraft(a)
}

func (e *Engine) updatePosition(f *domain.Flight, progress float64) {
	origin, _ := e.store.GetAirport(f.OriginCode)
	dest, _ := e.store.GetAirport(f.DestinationCode)
	pos := airbornePosition(origin, dest, progress)
	f.Position = &pos
}

// holdEntry returns the route progress where f entered its hold, defaulting
// to the holding fix if the engine never saw it enter.
func (e *Engine) holdEntry(f domain.Flight) float64 {
	if p, ok := e.held[f.ID]; ok {
		return p
	}
	origin, _ := e.store.GetAirport(f.OriginCode)
	dest, _ := e.store.GetAirport(f.DestinationCode)
	p := holdFixProgress(origin, dest)
	e.held[f.ID] = p
	return p
}

// updateHoldingPosition places f on its racetrack, elapsed into the lap. The
// racetrack starts where f entered its hold (normally the holding fix), flown
// on the great-circle bearing there, and is scaled down on short routes.
func (e *Engine) updateHoldingPosition(f *domain.Flight, elapsed time.Duration) {
	origin, _ := e.store.GetAirport(f.OriginCode)
	dest, _ := e.store.GetAirport(f.DestinationCode)
	atFix := airbornePosition(origin, dest, e.holdEntry(*f))
	scale := holdScale(greatCircleKm(airportLatLon(origin), airportLatLon(dest)))
	pos := racetrackPosition(latLon{atFix.Lat, atFix.Lon}, atFix.Heading, scale, elapsed)
	f.Position = &pos
}
