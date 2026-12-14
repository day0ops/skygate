package sim

import (
	"hash/fnv"
	"math"
	"math/rand"
	"time"

	"skygate/internal/domain"
)

// flightSeed derives a deterministic seed from a flight ID and a purpose
// label, so different random decisions about the same flight don't
// correlate with each other just because they share an ID, while still
// being perfectly stable across every tick for that flight.
func flightSeed(flightID, purpose string) int64 {
	h := fnv.New64a()
	_, _ = h.Write([]byte(flightID + ":" + purpose))
	return int64(h.Sum64())
}

func flightRand(flightID, purpose string) *rand.Rand {
	return rand.New(rand.NewSource(flightSeed(flightID, purpose)))
}

// airbornePosition returns the flight's position at progress in [0, 1] along
// the great circle from origin to dest. Heading is the bearing toward dest.
func airbornePosition(origin, dest domain.Airport, progress float64) domain.Position {
	a, b := airportLatLon(origin), airportLatLon(dest)
	p := interpolateGreatCircle(a, b, progress)

	// Near the endpoint the bearing toward dest is unstable, so use the
	// bearing from a slightly earlier point instead.
	from := p
	if progress >= 0.999 {
		from = interpolateGreatCircle(a, b, progress-0.001)
	}
	return domain.Position{Lat: p.Lat, Lon: p.Lon, Heading: initialBearing(from, b), Progress: progress}
}

const (
	holdChance = 0.28

	// The lap is a fixed duration rather than track length over cruise
	// velocity: at airborneVelocityKmPerSec a 12 s lap would span about
	// 900 km, roughly 3 px on screen. The racetrack is sized to be visible.
	holdingDuration  = 12 * time.Second
	holdTurnRadiusKm = 220.0
	holdLegKm        = 800.0

	// Chance that a flight cancels before departure. With delayChance at 0.2
	// this is about 5% of all flights.
	cancelChanceDelayed = 0.15
	cancelChanceOnTime  = 0.025

	// holdFixKm is the distance before the destination at which a holding
	// flight enters its racetrack.
	holdFixKm = 250.0

	// holdExitSlack lets a hold end on the tick that falls a few ms short of
	// holdingDuration due to scheduler jitter, instead of a whole tick later.
	holdExitSlack = 100 * time.Millisecond

	// Short routes shrink the racetrack so its leg spans at most this share
	// of the route, keeping it between the airports. minHoldScale keeps it
	// visible on the shortest routes.
	holdLegRouteShare = 0.4
	minHoldScale      = 0.25
)

// holdDecision reports whether flightID holds before landing. It is derived
// deterministically from the flight ID so it is stable across ticks without
// storing new state.
func holdDecision(flightID string) bool {
	return flightRand(flightID, "hold").Float64() < holdChance
}

// cancelDecision reports whether flightID cancels before departure. delayed
// flights cancel far more often. It is derived deterministically from the
// flight ID so it is stable across ticks without storing new state.
func cancelDecision(flightID string, delayed bool) bool {
	chance := cancelChanceOnTime
	if delayed {
		chance = cancelChanceDelayed
	}
	return flightRand(flightID, "cancel").Float64() < chance
}

// holdFixProgress returns the route progress of the holding fix, holdFixKm
// before the destination but never earlier than the route midpoint so short
// routes still fly most of their leg before holding.
func holdFixProgress(origin, dest domain.Airport) float64 {
	dist := greatCircleKm(airportLatLon(origin), airportLatLon(dest))
	return math.Max(0.5, 1-holdFixKm/dist)
}

// holdScale returns the factor applied to the racetrack's leg and turn radius
// for a route of routeKm: 1 on long routes, shrinking on short ones down to
// minHoldScale.
func holdScale(routeKm float64) float64 {
	return math.Min(1, math.Max(minHoldScale, holdLegRouteShare*routeKm/holdLegKm))
}

// racetrackPosition returns the position on a right-hand racetrack that
// starts and ends at fix, flown over one holdingDuration. courseDeg is the
// inbound course toward the airport; the track lies to the right of the
// course, and its first turn extends one turn radius past the fix toward the
// airport. scale (from holdScale) sizes the leg and turn radius. Position.Progress
// is the fraction of the lap completed.
func racetrackPosition(fix latLon, courseDeg, scale float64, elapsed time.Duration) domain.Position {
	frac := math.Min(math.Max(float64(elapsed)/float64(holdingDuration), 0), 1)
	r, l := scale*holdTurnRadiusKm, scale*holdLegKm
	d := frac * (2*math.Pi*r + 2*l)

	// along points down the course, right is 90 degrees clockwise from it.
	var along, right, turn float64
	switch {
	case d < math.Pi*r:
		a := d / r
		along, right, turn = r*math.Sin(a), r-r*math.Cos(a), a
	case d < math.Pi*r+l:
		along, right, turn = -(d - math.Pi*r), 2*r, math.Pi
	case d < 2*math.Pi*r+l:
		a := (d - math.Pi*r - l) / r
		along, right, turn = -l-r*math.Sin(a), r+r*math.Cos(a), math.Pi+a
	default:
		along, right, turn = -l+(d-2*math.Pi*r-l), 0, 2*math.Pi
	}

	c := degToRad(courseDeg)
	p := offsetKm(fix, along*math.Sin(c)+right*math.Cos(c), along*math.Cos(c)-right*math.Sin(c))
	heading := math.Mod(courseDeg+radToDeg(turn), 360)
	if heading < 0 {
		heading += 360
	}
	return domain.Position{Lat: p.Lat, Lon: p.Lon, Heading: heading, Progress: frac}
}
