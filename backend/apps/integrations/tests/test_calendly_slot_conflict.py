"""Tests for Calendly error extraction and mapping."""

from unittest.mock import MagicMock
from django.test import TestCase

from apps.integrations.api.calendly import (
    CALENDLY_SCHEDULING_API_UNAVAILABLE_CODE,
    CALENDLY_SLOT_UNAVAILABLE_CODE,
    _calendly_api_error_response,
    _extract_calendly_error_message,
    _is_scheduling_api_unavailable_message,
    _is_slot_unavailable_message,
)


class CalendlyErrorExtractionTests(TestCase):
    def test_extracts_details_array(self):
        resp = MagicMock()
        resp.json.return_value = {
            "title": "Invalid Argument",
            "message": "The supplied parameters are invalid",
            "details": [
                {"parameter": "location", "message": "Specified location kind is not configured"}
            ],
        }
        msg = _extract_calendly_error_message(resp)
        self.assertIn("location: Specified location kind is not configured", msg)

    def test_empty_body_uses_status_code_and_reason(self):
        resp = MagicMock()
        resp.json.side_effect = ValueError("No JSON")
        resp.text = ""
        resp.status_code = 403
        resp.reason = "Forbidden"
        msg = _extract_calendly_error_message(resp)
        self.assertEqual(msg, "HTTP 403 Forbidden")

    def test_none_response(self):
        self.assertEqual(_extract_calendly_error_message(None), "Unknown Calendly error")


class CalendlySchedulingApiUnavailableTests(TestCase):
    def test_status_code_403_detected(self):
        self.assertTrue(_is_scheduling_api_unavailable_message("Some error", status_code=403))

    def test_permission_denied_detected(self):
        self.assertTrue(_is_scheduling_api_unavailable_message("You do not have permission to access this resource."))

    def test_unknown_calendly_error_detected(self):
        self.assertTrue(_is_scheduling_api_unavailable_message("Unknown Calendly error"))

    def test_scheduling_api_paid_detected(self):
        self.assertTrue(_is_scheduling_api_unavailable_message("Programmatic scheduling api requires paid plan"))

    def test_403_maps_to_scheduling_api_unavailable_response(self):
        resp = _calendly_api_error_response("Unknown Calendly error", prefix="Failed to create meeting", status_code=403)
        self.assertEqual(resp.status_code, 403)
        self.assertEqual(resp.data["code"], CALENDLY_SCHEDULING_API_UNAVAILABLE_CODE)
        self.assertIn("paid Calendly plans", resp.data["error"])

    def test_unknown_error_maps_to_scheduling_api_unavailable_response(self):
        resp = _calendly_api_error_response("Unknown Calendly error", prefix="Failed to create meeting")
        self.assertEqual(resp.status_code, 403)
        self.assertEqual(resp.data["code"], CALENDLY_SCHEDULING_API_UNAVAILABLE_CODE)


class CalendlySlotUnavailableMessageTests(TestCase):
    def test_detects_already_scheduled_message(self):
        self.assertTrue(
            _is_slot_unavailable_message(
                "The time slot has already been scheduled"
            )
        )

    def test_detects_not_available_message(self):
        self.assertTrue(
            _is_slot_unavailable_message("This time is not available")
        )

    def test_ignores_unrelated_errors(self):
        self.assertFalse(_is_slot_unavailable_message("Invalid access token"))


class CalendlyCreateMeetingSlotConflictTests(TestCase):
    def test_slot_unavailable_error_response(self):
        response = _calendly_api_error_response(
            "The time slot has already been scheduled",
            prefix="Failed to create meeting",
        )
        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.data["code"], CALENDLY_SLOT_UNAVAILABLE_CODE)
        self.assertIn("no longer available", response.data["error"].lower())
