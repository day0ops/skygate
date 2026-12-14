package sim

import (
	"math"
	"testing"
)

var (
	ptSFO = latLon{37.6213, -122.3790}
	ptJFK = latLon{40.6413, -73.7781}
	ptLHR = latLon{51.4700, -0.4543}
	ptFRA = latLon{50.0379, 8.5622}
	ptSYD = latLon{-33.9399, 151.1753}
	ptNRT = latLon{35.7720, 140.3929}
)

func TestGreatCircleKmKnownPairs(t *testing.T) {
	if d := greatCircleKm(ptSFO, ptSYD); math.Abs(d-11940) > 30 {
		t.Errorf("SFO-SYD = %.1f km, want 11940 +/- 30", d)
	}
	if d := greatCircleKm(ptLHR, ptFRA); math.Abs(d-655) > 10 {
		t.Errorf("LHR-FRA = %.1f km, want 655 +/- 10", d)
	}
}

func TestInterpolateGreatCircleEndpointsAndMidpoint(t *testing.T) {
	start := interpolateGreatCircle(ptJFK, ptLHR, 0)
	end := interpolateGreatCircle(ptJFK, ptLHR, 1)
	if math.Abs(start.Lat-ptJFK.Lat) > 1e-9 || math.Abs(start.Lon-ptJFK.Lon) > 1e-9 {
		t.Errorf("t=0 = %+v, want %+v", start, ptJFK)
	}
	if math.Abs(end.Lat-ptLHR.Lat) > 1e-9 || math.Abs(end.Lon-ptLHR.Lon) > 1e-9 {
		t.Errorf("t=1 = %+v, want %+v", end, ptLHR)
	}

	mid := interpolateGreatCircle(ptJFK, ptLHR, 0.5)
	if mid.Lat <= ptJFK.Lat || mid.Lat <= ptLHR.Lat {
		t.Errorf("midpoint lat %.3f should bow poleward of both endpoints (%.3f, %.3f)", mid.Lat, ptJFK.Lat, ptLHR.Lat)
	}
}

func TestInitialBearing(t *testing.T) {
	if b := initialBearing(latLon{0, 0}, latLon{0, 10}); math.Abs(b-90) > 1e-6 {
		t.Errorf("due east bearing = %v, want 90", b)
	}
	if b := initialBearing(latLon{0, 0}, latLon{10, 0}); math.Abs(b) > 1e-6 {
		t.Errorf("due north bearing = %v, want 0", b)
	}
	if b := initialBearing(ptJFK, ptLHR); b <= 45 || b >= 60 {
		t.Errorf("JFK->LHR bearing = %v, want within (45, 60)", b)
	}
}

func TestInterpolateAcrossAntimeridian(t *testing.T) {
	mid := interpolateGreatCircle(ptSFO, ptNRT, 0.5)
	if !(mid.Lon >= -180 && mid.Lon <= -150) && !(mid.Lon >= 150 && mid.Lon < 180) {
		t.Errorf("SFO->NRT midpoint lon = %v, want over the Pacific", mid.Lon)
	}
}

func TestOffsetKm(t *testing.T) {
	north := offsetKm(latLon{0, 0}, 0, 111.195)
	if math.Abs(north.Lat-1) > 1e-6 {
		t.Errorf("north offset lat = %v, want 1", north.Lat)
	}
	east := offsetKm(latLon{0, 179.5}, 111.195, 0)
	if math.Abs(east.Lon-(-179.5)) > 1e-6 {
		t.Errorf("east offset lon = %v, want -179.5", east.Lon)
	}
}
