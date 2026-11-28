// Drawing a PDF's pages in the app (hayro), off the window's thread: see src/pdf_pages.rs.

use marginalia_lib::pages::render_pages;
use marginalia_lib::pdf_pages::PdfPages;

/// A PDF's bytes, made by Typst: pages `width` × `height` points, with a black box at the top left of the first.
fn a_pdf(pages: usize) -> Vec<u8> {
    let note = format!(
        "#set page(width: 300pt, height: 200pt, margin: 0pt)\n#place(rect(width: 100pt, height: 50pt, fill: black, stroke: none))\n{}",
        "#pagebreak()\nMore. ".repeat(pages - 1)
    );
    render_pages(&note).unwrap().pdf().unwrap()
}

/// A PNG's pixels (RGBA), its width and height.
fn pixels(png: &[u8]) -> (Vec<u8>, u32, u32) {
    let mut reader = png::Decoder::new(std::io::Cursor::new(png)).read_info().unwrap();
    let mut pixels = vec![0; reader.output_buffer_size().unwrap()];
    let info = reader.next_frame(&mut pixels).unwrap();
    let channels = info.color_type.samples();
    let rgba = pixels[..info.buffer_size()].chunks(channels).flat_map(|p| [p[0], p[1], p[2], if channels == 4 { p[3] } else { 255 }]).collect();
    (rgba, info.width, info.height)
}

#[test]
fn a_pdf_is_opened_from_its_bytes_and_says_how_many_pages_it_has() {
    let pdf = PdfPages::open(a_pdf(3)).unwrap();

    assert_eq!(pdf.count(), 3);
}

#[test]
fn what_isnt_a_pdf_is_refused() {
    assert!(PdfPages::open(b"Not a PDF at all.".to_vec()).is_err());
}

#[test]
fn a_page_is_drawn_as_a_png_at_the_size_asked() {
    let pdf = PdfPages::open(a_pdf(1)).unwrap();

    let (_, width, height) = pixels(&pdf.picture(1, 2.0).unwrap());

    assert_eq!((width, height), (600, 400));
}

#[test]
fn a_page_shows_what_the_pdf_has_on_it_on_white() {
    let pdf = PdfPages::open(a_pdf(1)).unwrap();

    let (rgba, width, _) = pixels(&pdf.picture(1, 1.0).unwrap());
    let at = |x: u32, y: u32| &rgba[((y * width + x) * 4) as usize..][..4];

    assert_eq!(at(50, 25), [0, 0, 0, 255], "the box is black");
    assert_eq!(at(200, 150), [255, 255, 255, 255], "the rest is white");
}

#[test]
fn pages_are_numbered_from_one_and_a_page_that_isnt_there_has_no_picture() {
    let pdf = PdfPages::open(a_pdf(2)).unwrap();

    assert!(pdf.picture(2, 1.0).is_some());
    assert!(pdf.picture(0, 1.0).is_none());
    assert!(pdf.picture(3, 1.0).is_none());
}

#[test]
fn text_in_the_standard_pdf_fonts_is_drawn_even_when_the_pdf_doesnt_include_them() {
    // A one-page PDF writing "Hello" in Helvetica, which it doesn't include (as older papers do).
    let pdf = PdfPages::open(helvetica_pdf()).unwrap();

    let (rgba, _, _) = pixels(&pdf.picture(1, 2.0).unwrap());

    assert!(rgba.chunks(4).any(|p| p[0] < 100), "some of the text is drawn dark");
}

/// A minimal PDF with "Hello" in Helvetica, not embedded.
fn helvetica_pdf() -> Vec<u8> {
    let objects = [
        "<< /Type /Catalog /Pages 2 0 R >>",
        "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 100] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
        "<< /Length 44 >>\nstream\nBT /F1 36 Tf 10 30 Td (Hello) Tj ET\nendstream",
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ];
    let mut pdf = b"%PDF-1.4\n".to_vec();
    let mut offsets = Vec::new();
    for (i, object) in objects.iter().enumerate() {
        offsets.push(pdf.len());
        pdf.extend(format!("{} 0 obj\n{}\nendobj\n", i + 1, object).bytes());
    }
    let xref = pdf.len();
    pdf.extend(format!("xref\n0 {}\n0000000000 65535 f \n", objects.len() + 1).bytes());
    for offset in offsets {
        pdf.extend(format!("{offset:010} 00000 n \n").bytes());
    }
    pdf.extend(format!("trailer\n<< /Size {} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n", objects.len() + 1).bytes());
    pdf
}
