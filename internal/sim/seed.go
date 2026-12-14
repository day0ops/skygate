package sim

import (
	"fmt"

	"skygate/internal/domain"
)

// seedAirports returns the fixed set of airports skygate operates between.
// Coordinates are real airport latitude and longitude in degrees.
func seedAirports() []domain.Airport {
	return []domain.Airport{
		{Code: "SFO", Name: "San Francisco Intl", City: "San Francisco", Lat: 37.6213, Lon: -122.379, Gates: []domain.Gate{{Code: "A1"}, {Code: "A2"}}},
		{Code: "JFK", Name: "John F. Kennedy Intl", City: "New York", Lat: 40.6413, Lon: -73.7781, Gates: []domain.Gate{{Code: "B1"}, {Code: "B2"}}},
		{Code: "LHR", Name: "London Heathrow", City: "London", Lat: 51.47, Lon: -0.4543, Gates: []domain.Gate{{Code: "C1"}, {Code: "C2"}}},
		{Code: "FRA", Name: "Frankfurt am Main", City: "Frankfurt", Lat: 50.0379, Lon: 8.5622, Gates: []domain.Gate{{Code: "D1"}, {Code: "D2"}}},
		{Code: "DXB", Name: "Dubai Intl", City: "Dubai", Lat: 25.2532, Lon: 55.3657, Gates: []domain.Gate{{Code: "E1"}, {Code: "E2"}}},
		{Code: "SIN", Name: "Singapore Changi", City: "Singapore", Lat: 1.3644, Lon: 103.9915, Gates: []domain.Gate{{Code: "F1"}, {Code: "F2"}}},
		{Code: "NRT", Name: "Narita Intl", City: "Tokyo", Lat: 35.772, Lon: 140.3929, Gates: []domain.Gate{{Code: "G1"}, {Code: "G2"}}},
		{Code: "SYD", Name: "Sydney Kingsford Smith", City: "Sydney", Lat: -33.9399, Lon: 151.1753, Gates: []domain.Gate{{Code: "H1"}, {Code: "H2"}}},
		{Code: "GRU", Name: "São Paulo/Guarulhos", City: "São Paulo", Lat: -23.4356, Lon: -46.4731, Gates: []domain.Gate{{Code: "I1"}, {Code: "I2"}}},
		{Code: "ORD", Name: "Chicago O'Hare", City: "Chicago", Lat: 41.9742, Lon: -87.9073, Gates: []domain.Gate{{Code: "J1"}, {Code: "J2"}}},
	}
}

// seedAircraft returns the fixed pool of aircraft skygate schedules flights
// with.
func seedAircraft() []domain.Aircraft {
	models := []string{"Boeing 737-800", "Airbus A320", "Boeing 787-9", "Airbus A350"}
	aircraft := make([]domain.Aircraft, 0, 8)
	for i := 0; i < 8; i++ {
		aircraft = append(aircraft, domain.Aircraft{
			ID:         domain.NewID("acf"),
			TailNumber: fmt.Sprintf("N%d%cSK", 100+i, 'A'+i),
			Model:      models[i%len(models)],
			Capacity:   160 + (i%3)*40,
			Status:     domain.AircraftAvailable,
		})
	}
	return aircraft
}
