from app.ai.check import check_draft

CONTEXT = """Application: Backend Engineer at Acme Corp in Pune. Applied on 1 Dec 2026.
Asha Rao (Recruiter at Acme) wrote on 3 Dec 2026: Please send your portfolio at https://acme.example/portfolio.
You wrote to asha@acme.example on 5 Dec 2026 about the 12 lakh range and 2 rounds of interviews."""


def kinds(draft: str):
    return {(f.kind, f.value) for f in check_draft(draft, CONTEXT).flags}


def test_a_draft_that_only_uses_facts_from_the_context_has_no_flags():
    draft = ("Hi Asha,\n\nI applied for Backend Engineer at Acme Corp on 1 December 2026 and "
             "wrote to asha@acme.example on 5 Dec. I'm still keen on the 12 lakh range.\n\nThanks")
    assert check_draft(draft, CONTEXT).flags == []


def test_an_invented_date_number_email_url_and_name_are_flagged():
    draft = ("Hi Asha, we spoke on 9 Jan 2027 about 45 candidates. Reach me at bob@x.example "
             "or https://other.example/me. Greetings to Zubin from Initech.")
    got = kinds(draft)
    assert ("date", "9 Jan 2027") in got
    assert ("number", "45") in got
    assert ("email", "bob@x.example") in got
    assert ("url", "https://other.example/me") in got
    assert ("name", "Zubin") in got and ("name", "Initech") in got


def test_dates_match_across_formats_and_a_missing_year():
    draft = "Following up on my note of 2026-12-05, and 3rd December, and Dec 1."
    assert check_draft(draft, CONTEXT).flags == []


def test_a_date_with_the_wrong_year_or_day_is_flagged():
    got = kinds("Per our chat on 3 Dec 2025 and 4 Dec.")
    assert ("date", "3 Dec 2025") in got and ("date", "4 Dec") in got


def test_numbers_in_dates_are_not_flagged_twice():
    assert [f.kind for f in check_draft("See you on 9 Jan 2027", CONTEXT).flags] == ["date"]


def test_commas_in_numbers_do_not_hide_an_invented_one():
    assert check_draft("About 1,200 people", "1200 people").flags == []
    assert [f.value for f in check_draft("About 1,300 people", "1200 people").flags] == ["1,300"]


def test_a_word_at_the_start_of_a_sentence_is_not_taken_for_a_name():
    assert check_draft("Thanks. Regards. Looking forward to it.", CONTEXT).flags == []


def test_placeholders_are_listed_and_block_composing_but_are_not_flags():
    draft = "I can start on [[fill: your notice period]] and [[fill: salary]]."
    result = check_draft(draft, CONTEXT)
    assert result.placeholders == ["[[fill: your notice period]]", "[[fill: salary]]"]
    assert result.blocks_compose is True and result.flags == []
    assert check_draft("Plain message", CONTEXT).blocks_compose is False


def test_each_thing_is_flagged_once():
    result = check_draft("Zubin, Zubin and zubin again. 77 and 77.", CONTEXT)
    assert {f.value for f in result.flags} == {"Zubin", "77"}
    assert len(result.flags) == 2


def test_as_dict_is_what_the_api_returns():
    out = check_draft("Call 77 [[fill: x]]", CONTEXT).as_dict()
    assert out == {"flags": [{"kind": "number", "value": "77"}], "placeholders": ["[[fill: x]]"],
                   "blocks_compose": True}
