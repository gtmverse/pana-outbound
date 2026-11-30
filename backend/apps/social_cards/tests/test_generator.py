from django.test import TestCase

from apps.social_cards.services.networking_layout import networking_recipe_from_prompt


class NetworkingLayoutTests(TestCase):
    def test_recipe_from_refine_prompt(self):
        prompt = "Center align. Remove photo background. Solid white only."
        rid = networking_recipe_from_prompt(prompt)
        self.assertEqual(rid, "networking_center_solid")

    def test_recipe_from_purple_gradient_background_prompt(self):
        prompt = "Background purple with white gradient"
        rid = networking_recipe_from_prompt(prompt)
        self.assertEqual(rid, "networking_gradient_left")

    def test_photo_left_for_crowd(self):
        rid = networking_recipe_from_prompt("Networking card with crowd photo background")
        self.assertEqual(rid, "networking_photo_left")
