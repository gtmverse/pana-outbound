"""A CSV row with a new email address is not automatically a new person.

The importer treated email as the whole of a person's identity: `email or
phone`, email first and phone never consulted when one was present. So a row
carrying a fresh address and a number already on file made a second Person, and
with it a second lead for the same human. On a contacts list that is untidy; on
a WhatsApp campaign it means the same handset is messaged twice.

Only one case changes: the email matches nobody and the phone matches someone.
Two people already distinct by email stay distinct.
"""

from django.test import TestCase

from apps.leads.models import Person
from apps.leads.models.lead import Lead
from apps.leads.services.csv_import import run_bulk_lead_import
from apps.users.models.user import User
from apps.workspaces.models.membership import WorkspaceMembership
from apps.workspaces.models.workspace import Workspace

PHONE = '+917708272266'
MAPPING = {
    'first_name': 'first_name',
    'last_name': 'last_name',
    'company': 'company',
    'email': 'email',
    'phone': 'phone',
}


class ResolvePersonByPhoneTest(TestCase):
    """get_or_create_person_by_phone did the "create" half only.

    Exactly one match fell straight through to Person.objects.create, so the
    resolver whose job is to avoid duplicate people made one every time. Its
    email counterpart has always returned the single match; primary_phone has
    no unique constraint, so the IntegrityError fallback never caught it.
    """

    def test_one_existing_person_is_returned_not_duplicated(self):
        from apps.leads.services.person_merge import get_or_create_person_by_phone

        known = Person.objects.create(full_name='Vignesh', primary_phone=PHONE)
        person, created = get_or_create_person_by_phone(PHONE, {'full_name': 'Other'})

        self.assertEqual(person.id, known.id)
        self.assertFalse(created)
        self.assertEqual(Person.objects.filter(primary_phone=PHONE).count(), 1)

    def test_a_number_nobody_holds_still_makes_a_person(self):
        from apps.leads.services.person_merge import get_or_create_person_by_phone

        person, created = get_or_create_person_by_phone(
            '919000000009', {'full_name': 'New'},
        )
        self.assertTrue(created)
        self.assertEqual(person.full_name, 'New')

    def test_it_does_not_overwrite_the_person_it_found(self):
        known = Person.objects.create(full_name='Vignesh', primary_phone=PHONE)
        from apps.leads.services.person_merge import get_or_create_person_by_phone

        get_or_create_person_by_phone(PHONE, {'full_name': 'Someone Else'})

        known.refresh_from_db()
        self.assertEqual(known.full_name, 'Vignesh')


class CsvImportPhoneIdentityTest(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email='csvidentity@example.com', password='password',
        )
        self.workspace = Workspace.objects.create(name='CSV Identity WS')
        WorkspaceMembership.objects.create(
            user=self.user, workspace=self.workspace, role='owner',
        )

    def _import(self, rows):
        return run_bulk_lead_import(
            rows, MAPPING, event=None, user=self.user,
            workspace_id=self.workspace.id,
        )

    def _row(self, first, email, phone):
        return {
            'first_name': first, 'last_name': '', 'company': 'Acme',
            'email': email, 'phone': phone,
        }

    def test_a_new_address_on_a_known_number_is_the_same_person(self):
        known = Person.objects.create(full_name='Vignesh', primary_phone=PHONE)

        self._import([self._row('CsvOne', 'csvone@example.com', PHONE)])

        self.assertEqual(Person.objects.filter(primary_phone=PHONE).count(), 1)
        self.assertEqual(Lead.objects.get(workspace=self.workspace).person_id, known.id)

    def test_it_matches_a_number_stored_in_another_shape(self):
        # One path saves E.164, another the digits alone. Comparing one shape
        # exactly is how the same handset became two people.
        known = Person.objects.create(full_name='Vignesh', primary_phone='917708272266')

        self._import([self._row('CsvOne', 'csvone@example.com', PHONE)])

        self.assertEqual(Lead.objects.get(workspace=self.workspace).person_id, known.id)

    def test_a_person_created_by_email_still_records_their_number(self):
        # The fallback can only find what was written down. Creating by email
        # left primary_phone empty, so the next row with the same number and a
        # different address matched nobody and made a second person — the
        # fallback looked like it worked and changed nothing.
        self._import([self._row('First', 'first@example.com', PHONE)])

        person = Lead.objects.get(workspace=self.workspace).person
        self.assertEqual(person.primary_phone, PHONE)

    def test_two_imports_of_one_number_under_two_addresses_stay_one_person(self):
        # The whole bug, end to end: two CSV files, same handset, different
        # addresses. This is what the live import actually did.
        self._import([self._row('First', 'first@example.com', PHONE)])
        self._import([self._row('Second', 'second@example.com', PHONE)])

        self.assertEqual(Person.objects.filter(primary_phone=PHONE).count(), 1)
        self.assertEqual(
            Lead.objects.filter(workspace=self.workspace)
            .values('person_id').distinct().count(),
            1,
        )

    def test_a_known_address_still_wins_over_the_number(self):
        # Email remains the first thing tried; this only adds a fallback.
        by_email = Person.objects.create(
            full_name='Row Person', primary_email='known@example.com',
        )
        Person.objects.create(full_name='By Phone', primary_phone=PHONE)

        self._import([self._row('Row', 'known@example.com', PHONE)])

        self.assertEqual(
            Lead.objects.get(workspace=self.workspace).person_id, by_email.id,
        )

    def test_an_address_held_under_another_name_falls_to_the_number(self):
        # The email's person is someone else (another first name), so it is
        # not this row's identity; the known number is.
        Person.objects.create(full_name='By Email', primary_email='known@example.com')
        by_phone = Person.objects.create(full_name='Row Person', primary_phone=PHONE)

        self._import([self._row('Row', 'known@example.com', PHONE)])

        lead = Lead.objects.get(workspace=self.workspace)
        self.assertEqual(lead.person_id, by_phone.id)
        self.assertEqual(lead.email, 'known@example.com')

    def test_two_strangers_are_still_two_people(self):
        self._import([
            self._row('A', 'a@example.com', '919000000001'),
            self._row('B', 'b@example.com', '919000000002'),
        ])

        self.assertEqual(Lead.objects.filter(workspace=self.workspace).count(), 2)
        self.assertEqual(
            Lead.objects.filter(workspace=self.workspace)
            .values('person_id').distinct().count(),
            2,
        )

    def test_a_row_with_no_phone_behaves_as_it_always_did(self):
        self._import([self._row('Emailer', 'emailer@example.com', '')])

        lead = Lead.objects.get(workspace=self.workspace)
        self.assertEqual(lead.person.primary_email, 'emailer@example.com')

    def test_a_row_with_no_email_behaves_as_it_always_did(self):
        self._import([self._row('Phoner', '', '919000000003')])

        self.assertEqual(
            Lead.objects.get(workspace=self.workspace).person.primary_phone,
            '919000000003',
        )

    def test_matching_by_phone_does_not_claim_the_persons_email(self):
        # The row's address belongs on the lead, not on a person who has been
        # identified some other way — overwriting it would rewrite an identity
        # the import was never asked to change.
        known = Person.objects.create(
            full_name='Vignesh', primary_phone=PHONE,
            primary_email='real@example.com',
        )

        self._import([self._row('CsvOne', 'csvone@example.com', PHONE)])

        known.refresh_from_db()
        self.assertEqual(known.primary_email, 'real@example.com')
