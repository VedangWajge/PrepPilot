from app.ai.pseudonymise import Masker, Person

ASHA = Person("CONTACT", "Asha Rao", email="asha@example.test", phone="+15550100123",
              linkedin_url="https://www.linkedin.com/in/asha-rao")
ME = Person("SENDER", "Dev Kumar")


def masker(*people, on=True):
    return Masker(list(people) or [ASHA, ME], mask_identifying=on)


def test_names_emails_urls_and_phones_become_tokens_and_come_back():
    m = masker()
    text = ("Hi Asha Rao, I am Dev Kumar. Write to asha@example.test or +1 555 010 0123, "
            "my profile is https://www.linkedin.com/in/asha-rao and my phone is +15550100123.")
    out = m.mask(text)
    for real in ("Asha", "Rao", "Dev", "Kumar", "example.test", "linkedin.com", "15550100123"):
        assert real not in out
    assert "<CONTACT_1>" in out and "<SENDER_1>" in out
    assert "<EMAIL_1>" in out and "<URL_1>" in out and "<PHONE_1>" in out
    assert m.unmask(out).replace("+1 555 010 0123", "X") == text.replace("+1 555 010 0123", "X")


def test_a_first_name_alone_is_masked_and_restored_as_written_in_the_record():
    m = masker(ASHA)
    out = m.mask("Thanks Asha, and regards to rao's team.")
    assert "Asha" not in out and "rao" not in out.lower().replace("<contact_1_last>", "")
    assert "<CONTACT_1_FIRST>" in out and "<CONTACT_1_LAST>" in out
    assert m.unmask(out) == "Thanks Asha, and regards to Rao's team."


def test_the_same_value_always_gets_the_same_token_across_items():
    m = masker(ASHA)
    first = m.mask("Mail asha@example.test")
    second = m.mask("again ASHA@example.test")
    assert first.endswith("<EMAIL_1>") and second.endswith("<EMAIL_1>")


def test_unknown_emails_urls_employee_ids_and_addresses_are_found_too():
    m = masker(ASHA)
    out = m.mask("Ask bob@corp.example, see https://corp.example/jobs/42, EMP-48213, "
                 "12 Park Street.")
    assert "bob@corp.example" not in out and "corp.example/jobs" not in out
    assert "48213" not in out and "Park Street" not in out
    assert m.counts()["emails"] == 1 and m.counts()["urls"] == 1 and m.counts()["other"] == 2


def test_dates_and_ordinary_numbers_are_not_mistaken_for_phone_numbers():
    m = masker(ASHA)
    text = "Applied on 2026-12-01, 120000 applicants, salary 18 lakh, 3 rounds, 2026-12-01 09 am."
    assert m.mask(text) == text


def test_company_and_job_title_are_left_as_they_are():
    m = masker(ASHA)
    text = "Backend Engineer at Acme Corp in Pune"
    assert m.mask(text) == text


def test_sentence_punctuation_stays_outside_a_token():
    m = masker(ASHA)
    out = m.mask("Mail asha@example.test.")
    assert out == "Mail <EMAIL_1>."
    assert m.unmask(out) == "Mail asha@example.test."


def test_masking_off_keeps_names_and_emails_but_phones_are_still_masked():
    m = masker(on=False)
    out = m.mask("Asha Rao, asha@example.test, +15550100123, call 9876543210")
    assert "Asha Rao" in out and "asha@example.test" in out
    assert "15550100123" not in out and "9876543210" not in out
    assert m.unmask(out) == "Asha Rao, asha@example.test, +15550100123, call 9876543210"


def test_a_token_the_model_changed_in_case_still_goes_back():
    m = masker(ASHA)
    m.mask("Asha Rao")
    assert m.unmask("Hello <contact_1>!") == "Hello Asha Rao!"
    assert m.unmask("<UNKNOWN_9>") == "<UNKNOWN_9>"


def test_the_stored_map_holds_only_what_was_used():
    m = masker(ASHA, ME)
    m.mask("Hello Asha Rao")
    stored = m.map_for_storage()
    assert set(stored.values()) == {"Asha Rao"}
    assert "Dev" not in str(stored) and "asha@example.test" not in str(stored)


def test_short_names_and_the_placeholder_name_me_are_not_masked():
    m = masker(Person("SENDER", "Me"), Person("CONTACT", "Al"))
    assert m.mask("Me and Al went home") == "Me and Al went home"


def test_a_person_without_a_name_still_has_their_email_masked():
    m = masker(Person("CONTACT", None, email="x@y.example"))
    assert m.mask("write x@y.example") == "write <EMAIL_1>"


def test_counts_name_each_person_once():
    m = masker(ASHA)
    m.mask("Asha Rao and Asha and Rao")
    assert m.counts()["names"] == 1


def test_hostile_long_text_does_not_make_masking_slow():
    """Texts can be 20,000 characters. These shapes made a naive pattern take seconds."""
    import time

    from app.ai.check import check_draft

    m = masker(ASHA)
    for text in ("emp" + " " * 20000, "a" * 20000, "a." * 10000, "1" * 20000 + "x", "a@" * 10000):
        started = time.perf_counter()
        m.mask(text)
        check_draft(text, text)
        assert time.perf_counter() - started < 1.0
