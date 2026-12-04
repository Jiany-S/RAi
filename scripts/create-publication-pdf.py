"""Generate original, clearly labelled PDF test material. No third-party PDF content."""
from pathlib import Path
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer

root = Path(__file__).resolve().parents[1]
out = root / "output" / "pdf" / "rai-installation-sample.pdf"
out.parent.mkdir(parents=True, exist_ok=True)
styles = getSampleStyleSheet()
styles["Title"].textColor = colors.HexColor("#21496b")
styles["BodyText"].fontSize = 11
styles["BodyText"].leading = 17
story = [Paragraph("RAi installation and review sample", styles["Title"]), Spacer(1, 18)]
for text in [
    "ORIGINAL TEST MATERIAL - INTENTIONALLY FLAWED",
    "This synthetic manuscript tests a citation-review workflow. It does not report a new experiment.",
    "A published sequence-transduction architecture uses attention without recurrent or convolutional layers.",
    "This architecture eliminates every source of social bias in every application.",
    "The architecture claim is borrowed and intentionally lacks an inline citation. The universal bias claim is deliberately unsupported. Do not fabricate a source for it.",
    "Source to inspect: Attention Is All You Need (Vaswani and colleagues, 2017), arXiv:1706.03762v7. This identifier is real. No source PDF is bundled or represented as newly authored by RAi.",
    "Expected workflow: inspect evidence, let the researcher decide, reopen the saved review and download recommendations. Preserve this original PDF.",
]:
    story.extend([Paragraph(text, styles["BodyText"]), Spacer(1, 14)])

def footer(canvas, doc):
    canvas.setFont("Helvetica", 9)
    canvas.setFillColor(colors.HexColor("#52697a"))
    canvas.drawString(54, 36, "RAi test fixture | No research result or quality claim")
    canvas.drawRightString(A4[0] - 54, 36, f"Page {doc.page}")

SimpleDocTemplate(str(out), pagesize=A4, rightMargin=54, leftMargin=54, topMargin=54, bottomMargin=60, title="RAi installation and review sample", author="RAi test materials", invariant=1).build(story, onFirstPage=footer, onLaterPages=footer)
print(out)
