"""Spaced section letters (2026-12-10): "Section 489 F" is 489-F; "section 489 A person" is 489."""
from app.ai.intake_output_guard import mentioned_provisions, _mismatch


def test_spaced_letter_before_the_end_of_the_reference():
    assert mentioned_provisions("File under Section 489 F of the PPC.") == ["489-F"]
    assert mentioned_provisions("s. 302 B PPC") == ["302-B"]
    assert mentioned_provisions("see Section 489 F.") == ["489-F"]


def test_a_following_word_is_not_a_section_letter():
    assert mentioned_provisions("under section 489 A person who issues") == ["489"]


def test_existing_forms_unchanged():
    assert mentioned_provisions("section 489-F") == ["489-F"]
    assert mentioned_provisions("Section 489F") == ["489-F"]
    assert mentioned_provisions("Article 199 of the Constitution") == ["199"]


def test_plain_489_still_mismatches_a_bound_489_f():
    # The 2026-12-10 cheque diagnostic: the model wrote "Section 489 of the PPC"
    # with 489-F as the bound law. That is a different section, so it stays a mismatch.
    assert _mismatch("File a complaint under Section 489 of the PPC.", {"489-F"}) == ["489"]
    assert _mismatch("File a complaint under Section 489 F of the PPC.", {"489-F"}) == []


def test_prompt_asks_for_exact_section_labels():
    from app.ai.nodes import intake_node
    p = intake_node._SYSTEM if hasattr(intake_node, "_SYSTEM") else open(intake_node.__file__, encoding="utf-8").read()
    assert 'write "489-F", never "489"' in p
    assert 'including any letter (e.g. "489-F", not "489")' in p
