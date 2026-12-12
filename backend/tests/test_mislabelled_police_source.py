"""'Police Law.pdf' is the Police Order 2002 filed as 'Police Act 1861' (2026-12-11)."""
from langchain_core.documents import Document

from app.ai.nodes.retrieval_node import _docs_to_chunks
from app.ai.pipelines.retriever import is_mislabelled_source

BAD = {"statute": "Police Act 1861", "source_file": "Police Law.pdf", "section_number": "135",
       "chunk_id": "statutes_police_act_1861_0270", "province": "federal"}
GOOD = {"statute": "Police Order 2002", "source_file": "police-order-2002.pdf", "section_number": "134",
        "chunk_id": "statutes_police_order_2002_0455", "province": "punjab"}


def test_predicate():
    assert is_mislabelled_source(BAD)
    assert not is_mislabelled_source(GOOD)
    assert not is_mislabelled_source({"statute": "Police Act 1861", "source_file": "police-act-1861.pdf"})
    assert not is_mislabelled_source(None)


def test_retrieval_drops_the_mislabelled_chunk_only():
    docs = [Document(page_content="135. (g) direct the District Police Officer to register the FIR", metadata=BAD),
            Document(page_content="134. Police to make inventory of unclaimed property, etc.", metadata=GOOD)]
    out = _docs_to_chunks(docs, "")
    assert [c["chunk_id"] for c in out] == [GOOD["chunk_id"]]
