package sim

import (
	"math"

	"skygate/internal/domain"
)

const (
	earthRadiusKm = 6371.0
	// kmPerDegLat is the arc length of one degree of latitude on the spherical earth.
	kmPerDegLat = 111.195
)

// latLon is a geographic point in degrees.
type latLon struct{ Lat, Lon float64 }

func airportLatLon(a domain.Airport) latLon {
	return latLon{Lat: a.Lat, Lon: a.Lon}
}

func degToRad(d float64) float64 { return d * math.Pi / 180 }
func radToDeg(r float64) float64 { return r * 180 / math.Pi }

// normalizeLon wraps a longitude into [-180, 180).
func normalizeLon(lon float64) float64 {
	return math.Mod(math.Mod(lon+180, 360)+360, 360) - 180
}

// greatCircleKm returns the haversine distance between a and b in kilometres.
func greatCircleKm(a, b latLon) float64 {
	lat1, lat2 := degToRad(a.Lat), degToRad(b.Lat)
	dLat := lat2 - lat1
	dLon := degToRad(b.Lon - a.Lon)
	h := math.Sin(dLat/2)*math.Sin(dLat/2) + math.Cos(lat1)*math.Cos(lat2)*math.Sin(dLon/2)*math.Sin(dLon/2)
	return 2 * earthRadiusKm * math.Asin(math.Min(1, math.Sqrt(h)))
}

// interpolateGreatCircle returns the point at fraction t in [0, 1] along the
// great circle from a to b, using spherical linear interpolation. Working on
// unit vectors makes it correct across the antimeridian and near the poles.
func interpolateGreatCircle(a, b latLon, t float64) latLon {
	va, vb := toUnitVector(a), toUnitVector(b)
	dot := math.Max(-1, math.Min(1, va[0]*vb[0]+va[1]*vb[1]+va[2]*vb[2]))
	omega := math.Acos(dot)
	if omega < 1e-12 {
		return a
	}
	wa := math.Sin((1-t)*omega) / math.Sin(omega)
	wb := math.Sin(t*omega) / math.Sin(omega)
	x := wa*va[0] + wb*vb[0]
	y := wa*va[1] + wb*vb[1]
	z := wa*va[2] + wb*vb[2]
	return latLon{
		Lat: radToDeg(math.Atan2(z, math.Hypot(x, y))),
		Lon: radToDeg(math.Atan2(y, x)),
	}
}

func toUnitVector(p latLon) [3]float64 {
	lat, lon := degToRad(p.Lat), degToRad(p.Lon)
	return [3]float64{math.Cos(lat) * math.Cos(lon), math.Cos(lat) * math.Sin(lon), math.Sin(lat)}
}

// initialBearing returns the bearing at a toward b in degrees true, clockwise
// from north, in [0, 360).
func initialBearing(a, b latLon) float64 {
	lat1, lat2 := degToRad(a.Lat), degToRad(b.Lat)
	dLon := degToRad(b.Lon - a.Lon)
	y := math.Sin(dLon) * math.Cos(lat2)
	x := math.Cos(lat1)*math.Sin(lat2) - math.Sin(lat1)*math.Cos(lat2)*math.Cos(dLon)
	return math.Mod(radToDeg(math.Atan2(y, x))+360, 360)
}

// offsetKm moves p by eastKm and northKm on the local tangent plane. It is
// only accurate for short distances such as a holding pattern.
func offsetKm(p latLon, eastKm, northKm float64) latLon {
	lat := p.Lat + northKm/kmPerDegLat
	lon := p.Lon + eastKm/(kmPerDegLat*math.Cos(degToRad(p.Lat)))
	return latLon{Lat: lat, Lon: normalizeLon(lon)}
}
