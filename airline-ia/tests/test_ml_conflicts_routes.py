import unittest
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import Mock, patch

from flask import Flask

from routes import ml_conflicts_routes


class OperationalDisruptionDetectionTests(unittest.TestCase):
    def setUp(self):
        self.departure = datetime(2026, 11, 20, 10, tzinfo=timezone.utc)

    def make_flight(
        self,
        flight_id,
        flight_number,
        departure,
        duration_minutes=120,
        status="Scheduled",
        aircraft_status="Active",
    ):
        aircraft = SimpleNamespace(
            refAircraft="aircraft-1",
            registration="5R-AAA",
            aircraftStatus=aircraft_status,
        )
        return SimpleNamespace(
            refFlight=flight_id,
            flightNumber=flight_number,
            depAirportCode="TNR",
            arrAirportCode="CDG",
            departureTime=departure,
            arrivalTime=departure + timedelta(minutes=duration_minutes),
            flightStatus=status,
            refAircraft="aircraft-1",
            aircraft=aircraft,
            stopoverCodes=None,
            stopoverMins=None,
        )

    def test_detects_flight_assigned_to_unavailable_aircraft(self):
        flight = self.make_flight(
            "flight-1",
            "MD101",
            self.departure,
            aircraft_status="Maintenance",
        )

        conflicts = ml_conflicts_routes.detect_operational_disruptions(
            [flight],
            maintenance_slots=[],
        )

        self.assertEqual([conflict["type"] for conflict in conflicts], ["AIRCRAFT_UNAVAILABLE"])
        self.assertTrue(conflicts[0]["blocking"])

    def test_detects_flight_overlapping_aircraft_maintenance(self):
        flight = self.make_flight("flight-1", "MD101", self.departure)
        maintenance = SimpleNamespace(
            refMaintSlot="maintenance-1",
            refAircraft="aircraft-1",
            startTime=self.departure + timedelta(minutes=60),
            endTime=self.departure + timedelta(minutes=180),
            maintStatus="Planned",
        )

        conflicts = ml_conflicts_routes.detect_operational_disruptions(
            [flight],
            maintenance_slots=[maintenance],
        )

        self.assertEqual([conflict["type"] for conflict in conflicts], ["AIRCRAFT_MAINTENANCE"])
        self.assertEqual(conflicts[0]["overlapMinutes"], 60)

    def test_flags_delay_propagation_risk_without_blocking_the_schedule(self):
        inbound = self.make_flight(
            "flight-1",
            "MD101",
            self.departure,
            status="Delayed",
        )
        following = self.make_flight(
            "flight-2",
            "MD102",
            inbound.arrivalTime + timedelta(minutes=50),
        )

        conflicts = ml_conflicts_routes.detect_operational_disruptions(
            [inbound, following],
            maintenance_slots=[],
        )
        delay_risks = [
            conflict for conflict in conflicts
            if conflict["type"] == "DELAY_PROPAGATION"
        ]

        self.assertEqual(len(delay_risks), 1)
        self.assertEqual(delay_risks[0]["gapMinutes"], 50)
        self.assertFalse(delay_risks[0]["blocking"])

    def test_detects_invalid_flight_time_window(self):
        flight = self.make_flight("flight-1", "MD101", self.departure)
        flight.arrivalTime = flight.departureTime

        conflicts = ml_conflicts_routes.detect_operational_disruptions(
            [flight],
            maintenance_slots=[],
        )

        self.assertEqual(conflicts[0]["type"], "INVALID_TIME_WINDOW")
        self.assertTrue(conflicts[0]["blocking"])


class OptimizeFlightsTests(unittest.TestCase):
    def test_optimization_uses_ref_flight_for_each_conflict_shape(self):
        cases = [
            (
                "unassigned flight",
                {
                    "type": "UNASSIGNED_AIRCRAFT",
                    "flightA": {"refFlight": "flight-a"},
                    "flightB": None,
                    "reason": "Aircraft is not assigned.",
                },
                "flight-a",
            ),
            (
                "second flight in a conflict",
                {
                    "type": "AIRCRAFT_OVERLAP",
                    "flightA": {"refFlight": "flight-a"},
                    "flightB": {"refFlight": "flight-b"},
                    "reason": "Flights overlap.",
                },
                "flight-b",
            ),
        ]

        app = Flask(__name__)
        for name, conflict, expected_flight_id in cases:
            with self.subTest(name=name):
                target_flight = SimpleNamespace(
                    refFlight=expected_flight_id,
                    flightNumber=expected_flight_id.upper(),
                    refAircraft="aircraft-current",
                    aircraft=None,
                )
                session = Mock()
                session.get.return_value = target_flight
                fake_flight = type(
                    "FakeFlight",
                    (),
                    {"query": SimpleNamespace(all=Mock(return_value=[target_flight]))},
                )

                with (
                    app.app_context(),
                    patch.object(ml_conflicts_routes, "Flight", fake_flight),
                    patch.object(
                        ml_conflicts_routes,
                        "db",
                        SimpleNamespace(session=session),
                    ),
                    patch.object(
                        ml_conflicts_routes,
                        "detect_conflicts",
                        side_effect=[[conflict], []],
                    ),
                    patch.object(
                        ml_conflicts_routes,
                        "find_replacement_aircraft",
                        return_value=None,
                    ),
                ):
                    response, status = (
                        ml_conflicts_routes.optimize_flights.__wrapped__()
                    )

                self.assertEqual(status, 200)
                self.assertEqual(
                    response.get_json()["details"][0]["status"],
                    "UNRESOLVED",
                )
                session.get.assert_called_once_with(
                    fake_flight,
                    expected_flight_id,
                )

    def test_optimization_does_not_reassign_for_weather_advisory(self):
        app = Flask(__name__)
        weather_conflict = {
            "type": "WEATHER_DISRUPTION",
            "flightA": {"refFlight": "flight-a"},
            "flightB": None,
            "reason": "High weather risk.",
        }
        session = Mock()
        fake_flight = type(
            "FakeFlight",
            (),
            {"query": SimpleNamespace(all=Mock(return_value=[]))},
        )

        with (
            app.app_context(),
            patch.object(ml_conflicts_routes, "Flight", fake_flight),
            patch.object(
                ml_conflicts_routes,
                "db",
                SimpleNamespace(session=session),
            ),
            patch.object(
                ml_conflicts_routes,
                "detect_conflicts",
                side_effect=[[weather_conflict], [weather_conflict]],
            ),
            patch.object(
                ml_conflicts_routes,
                "find_replacement_aircraft",
            ) as find_replacement,
        ):
            response, status = ml_conflicts_routes.optimize_flights.__wrapped__()

        self.assertEqual(status, 200)
        self.assertEqual(response.get_json()["details"], [])
        session.get.assert_not_called()
        find_replacement.assert_not_called()


if __name__ == "__main__":
    unittest.main()
