"""Generate T-21 attachment parsing fixtures with unique markers.

Run: D:\\DSH-Apps\\Python312\\python.exe scripts/generate-attachment-fixtures.py
Outputs static fixtures under tests/fixtures/attachments (used by tests).
"""
from __future__ import annotations

import io
import json
import os
import zipfile
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont
from docx import Document
from docx.shared import Pt
from openpyxl import Workbook
from pptx import Presentation
from pptx.util import Inches
from pypdf import PdfReader, PdfWriter
import fitz
from fitz import open as fitz_open
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas as rl_canvas

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "tests" / "fixtures" / "attachments"
OUT.mkdir(parents=True, exist_ok=True)

MARKERS = {
    "md_start": "T21-MD-START-7f3a",
    "md_middle": "T21-MD-MIDDLE-c91e",
    "md_end": "T21-MD-END-4b2d",
    "txt": "T21-TXT-MARKER-11aa",
    "json": "T21-JSON-MARKER-22bb",
    "csv": "T21-CSV-MARKER-33cc",
    "code": "T21-CODE-MARKER-44dd",
    "png": "T21-PNG-MARKER-55ee",
    "jpg": "T21-JPG-MARKER-66ff",
    "webp": "T21-WEBP-MARKER-77aa",
    "pdf_p1": "T21-PDF-PAGE1-MARKER-88bb",
    "pdf_p2": "T21-PDF-PAGE2-MARKER-99cc",
    "pdf_scanned": "T21-PDF-SCANNED-MARKER-aadd",
    "docx_heading": "T21-DOCX-HEADING-1234",
    "docx_body": "T21-DOCX-BODY-5678",
    "docx_table": "T21-DOCX-TABLE-90ab",
    "xlsx_sheet": "DataSheet",
    "xlsx_sheet2": "SummarySheet",
    "xlsx_a1": "T21-XLSX-A1-MARKER-cdef",
    "xlsx_b2": "T21-XLSX-B2-MARKER-0123",
    "xlsx_sheet2_a1": "T21-XLSX-SHEET2-MARKER-4567",
    "pptx_slide1": "T21-PPTX-SLIDE1-TITLE-89ab",
    "pptx_slide1_body": "T21-PPTX-SLIDE1-BODY-cdef",
    "pptx_slide2": "T21-PPTX-SLIDE2-TITLE-2345",
    "pptx_notes": "T21-PPTX-NOTES-6789",
    "pptx_table": "T21-PPTX-TABLE-abcd",
}


def write_text_files() -> None:
    lines = [f"# 路线图 W1（T-21 42KB MD 样例）", f"起始标记：{MARKERS['md_start']}", ""]
    body = []
    for i in range(1, 421):
        body.append(f"第 {i:03d} 行：这是用于验证 42KB Markdown 完整解析的正文内容，包含唯一标记时不应被截断。")
    # Put the middle marker roughly in the middle and keep the file > 42KB bytes.
    body.insert(len(body) // 2, f"中间标记：{MARKERS['md_middle']}")
    body.append(f"结尾标记：{MARKERS['md_end']}")
    text = "\n".join(lines + body) + "\n"
    # Pad Chinese/ASCII to guarantee >= 42000 bytes while keeping line structure.
    while len(text.encode("utf-8")) < 42500:
        body.insert(len(body) // 2, "补充行：确保 42KB 样例超过 42000 字节且保留唯一标记。")
        text = "\n".join(lines + body) + "\n"
    (OUT / "sample-42kb.md").write_text(text, encoding="utf-8")

    (OUT / "sample.txt").write_text(f"TXT 样例：{MARKERS['txt']}\n第二行内容\n", encoding="utf-8")
    (OUT / "sample.json").write_text(json.dumps({"marker": MARKERS["json"], "items": [1, 2, 3]}, ensure_ascii=False, indent=2), encoding="utf-8")
    (OUT / "sample.csv").write_text(f"name,marker\nalpha,{MARKERS['csv']}\nbeta,row2\n", encoding="utf-8")
    (OUT / "sample.js").write_text(f"// {MARKERS['code']}\nexport function t21Demo() {{ return '{MARKERS['code']}'; }}\n", encoding="utf-8")


def make_marker_image(marker: str, size=(720, 200)) -> Image.Image:
    img = Image.new("RGB", size, "white")
    draw = ImageDraw.Draw(img)
    try:
        font = ImageFont.truetype("C:/Windows/Fonts/arial.ttf", 34)
    except Exception:
        font = ImageFont.load_default()
    draw.text((24, 70), marker, fill="black", font=font)
    return img


def write_images() -> None:
    # Filenames carry the unique marker too, so the image parse unit (name) always exposes it;
    # the marker is also drawn in the pixels for vision/OCR end-to-end checks.
    make_marker_image(MARKERS["png"]).save(OUT / f"sample-{MARKERS['png']}.png", format="PNG")
    make_marker_image(MARKERS["jpg"]).save(OUT / f"sample-{MARKERS['jpg']}.jpg", format="JPEG", quality=92)
    make_marker_image(MARKERS["webp"]).save(OUT / f"sample-{MARKERS['webp']}.webp", format="WEBP", quality=90)


def write_pdfs() -> None:
    # 2-page text-layer PDF (ASCII markers, standard Helvetica via reportlab).
    buf = io.BytesIO()
    c = rl_canvas.Canvas(buf, pagesize=A4)
    for marker in (MARKERS["pdf_p1"], MARKERS["pdf_p2"]):
        c.setFont("Helvetica", 12)
        c.drawString(72, 760, "T-21 PDF text fixture")
        c.drawString(72, 720, marker)
        c.drawString(72, 700, "Additional line so this page has more than sixty characters of text for scan detection.")
        c.showPage()
    c.save()
    (OUT / "sample.pdf").write_bytes(buf.getvalue())

    # Encrypted PDF (real /Encrypt dictionary via pypdf).
    reader = PdfReader(io.BytesIO(buf.getvalue()))
    writer = PdfWriter()
    for page in reader.pages:
        writer.add_page(page)
    writer.encrypt("t21-password")
    enc = io.BytesIO()
    writer.write(enc)
    (OUT / "encrypted.pdf").write_bytes(enc.getvalue())

    # Scanned / image-only PDF: draw the marker into an image and insert it without a text layer.
    img_bytes = io.BytesIO()
    make_marker_image(MARKERS["pdf_scanned"], size=(900, 260)).save(img_bytes, format="PNG")
    doc = fitz_open()
    page = doc.new_page(width=595, height=842)
    page.insert_image(fitz.Rect(60, 120, 540, 420), stream=img_bytes.getvalue())
    (OUT / "scanned.pdf").write_bytes(doc.tobytes())
    doc.close()


def write_docx() -> None:
    doc = Document()
    doc.add_heading(MARKERS["docx_heading"], level=1)
    doc.add_paragraph("这是 T-21 Word 样例正文，包含标记：" + MARKERS["docx_body"] + "。")
    doc.add_heading("第二节：表格与空字段", level=2)
    table = doc.add_table(rows=2, cols=2)
    table.cell(0, 0).text = "列A"
    table.cell(0, 1).text = "列B"
    table.cell(1, 0).text = MARKERS["docx_table"]
    table.cell(1, 1).text = "值2"
    doc.add_paragraph("结尾段落：无更多内容。")
    doc.save(OUT / "sample.docx")


def write_xlsx() -> None:
    wb = Workbook()
    ws = wb.active
    ws.title = MARKERS["xlsx_sheet"]
    ws["A1"] = MARKERS["xlsx_a1"]
    ws["B2"] = MARKERS["xlsx_b2"]
    ws["C3"] = 42
    ws2 = wb.create_sheet(MARKERS["xlsx_sheet2"])
    ws2["A1"] = MARKERS["xlsx_sheet2_a1"]
    ws2["B1"] = "second sheet"
    wb.save(OUT / "sample.xlsx")


def write_pptx() -> None:
    prs = Presentation()
    layout = prs.slide_layouts[1]
    slide = prs.slides.add_slide(layout)
    slide.shapes.title.text = MARKERS["pptx_slide1"]
    slide.placeholders[1].text = "要点一：" + MARKERS["pptx_slide1_body"] + "\n要点二：普通文本"
    slide.notes_slide.notes_text_frame.text = "备注：" + MARKERS["pptx_notes"]
    slide2 = prs.slides.add_slide(layout)
    slide2.shapes.title.text = MARKERS["pptx_slide2"]
    slide2.placeholders[1].text = "第二张幻灯片正文"
    rows, cols = 2, 2
    table = slide2.shapes.add_table(rows, cols, Inches(1), Inches(4), Inches(5), Inches(1.2)).table
    table.cell(0, 0).text = "键"
    table.cell(0, 1).text = "值"
    table.cell(1, 0).text = MARKERS["pptx_table"]
    table.cell(1, 1).text = "表值"
    prs.save(OUT / "sample.pptx")


def write_negative_fixtures() -> None:
    # Corrupt / unsupported / encrypted-modern-office / legacy-office.
    (OUT / "corrupt.docx").write_bytes(b"PK\x03\x04" + b"not-a-valid-zip-central-directory" * 3)
    (OUT / "corrupt.pdf").write_bytes(b"%PDF-1.4\nthis is not a real pdf body")
    (OUT / "unsupported.dwg").write_bytes(b"AC1032" + b"T21-UNSUPPORTED-DWG-MARKER" * 4)
    cfb = bytes.fromhex("D0CF11E0A1B11AE1")
    (OUT / "encrypted.docx").write_bytes(cfb + b"T21-ENCRYPTED-OFFICE-PLACEHOLDER" * 4)
    for ext in ("doc", "xls", "ppt"):
        (OUT / f"legacy.{ext}").write_bytes(cfb + f"T21-LEGACY-{ext.upper()}-PLACEHOLDER".encode() * 4)

    # Zip-bomb style docx: a highly compressible 2 MiB zero entry (ratio > 100:1).
    with zipfile.ZipFile(OUT / "bomb.docx", "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("word/document.xml", b"0" * (2 * 1024 * 1024))
        zf.writestr("[Content_Types].xml", "<Types/>")


if __name__ == "__main__":
    write_text_files()
    write_images()
    write_pdfs()
    write_docx()
    write_xlsx()
    write_pptx()
    write_negative_fixtures()
    manifest = {
        "markers": MARKERS,
        "files": sorted(p.name for p in OUT.iterdir() if p.is_file()),
    }
    (OUT / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    print("fixtures written:", len(manifest["files"]), "files ->", OUT)
    for name in manifest["files"]:
        p = OUT / name
        print(f"  {name}: {p.stat().st_size} bytes")
