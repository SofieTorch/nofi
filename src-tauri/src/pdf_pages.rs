//! A PDF's pages drawn in the app (by hayro, the PDF renderer Typst uses), rather than in the
//! window by pdf.js: drawn off the window's thread, the reader stays smooth while pages are drawn.
//! See tests/pdf_pages.rs.

use hayro::hayro_interpret::font::{FontData, FontQuery, StandardFont};
use hayro::hayro_interpret::InterpreterSettings;
use hayro::hayro_syntax::Pdf;
use hayro::vello_cpu::color::palette::css::WHITE;
use hayro::{RenderCache, RenderSettings};
use std::sync::Arc;

/// The most pixels across or down a page's picture (what the window can show as one).
const MOST_SIDE: f32 = 16384.0;

/// An open PDF, to draw its pages.
pub struct PdfPages {
    pdf: Pdf,
}

impl PdfPages {
    /// Reads a PDF's bytes; an error if they aren't a PDF this can draw (one with a password, say).
    pub fn open(bytes: Vec<u8>) -> Result<Self, String> {
        let pdf = Pdf::new(Arc::new(bytes)).map_err(|e| format!("Couldn't read the PDF: {e:?}"))?;
        Ok(Self { pdf })
    }

    /// How many pages it has.
    pub fn count(&self) -> usize {
        self.pdf.pages().len()
    }

    /// Page `number` (from 1) drawn on white as a PNG, `pixels_per_point` pixels for each of its
    /// points; none if there's no such page.
    pub fn picture(&self, number: usize, pixels_per_point: f32) -> Option<Vec<u8>> {
        let page = self.pdf.pages().get(number.checked_sub(1)?)?;
        let (width, height) = page.render_dimensions();
        let scale = pixels_per_point.clamp(0.05, 16.0).min(MOST_SIDE / width.max(height).max(1.0));
        let settings = RenderSettings { x_scale: scale, y_scale: scale, bg_color: WHITE, ..Default::default() };
        let pixmap = hayro::render(page, &RenderCache::new(), &interpreter_settings(), &settings);
        crate::pictures::png(pixmap.width() as u32, pixmap.height() as u32, pixmap.data_as_u8_slice())
    }
}

/// How hayro reads a PDF: the 14 standard PDF fonts, which a PDF may use without including them
/// (as older papers do), are Typst's stand-ins for them; links' and notes' looks are drawn.
fn interpreter_settings() -> InterpreterSettings {
    fn standard(font: StandardFont) -> Option<(FontData, u32)> {
        use typst_assets::pdf::*;
        let bytes: &'static [u8] = match font {
            StandardFont::Helvetica => SANS,
            StandardFont::HelveticaBold => SANS_BOLD,
            StandardFont::HelveticaOblique => SANS_ITALIC,
            StandardFont::HelveticaBoldOblique => SANS_BOLD_ITALIC,
            StandardFont::Courier => FIXED,
            StandardFont::CourierBold => FIXED_BOLD,
            StandardFont::CourierOblique => FIXED_ITALIC,
            StandardFont::CourierBoldOblique => FIXED_BOLD_ITALIC,
            StandardFont::TimesRoman => SERIF,
            StandardFont::TimesBold => SERIF_BOLD,
            StandardFont::TimesItalic => SERIF_ITALIC,
            StandardFont::TimesBoldItalic => SERIF_BOLD_ITALIC,
            StandardFont::ZapfDingBats => DING_BATS,
            StandardFont::Symbol => SYMBOL,
        };
        Some((Arc::new(bytes), 0))
    }
    InterpreterSettings {
        font_resolver: Arc::new(|query| match query {
            FontQuery::Standard(font) => standard(*font),
            FontQuery::Fallback(fallback) => standard(fallback.pick_standard_font()),
        }),
        cmap_resolver: Arc::new(|_| None),
        warning_sink: Arc::new(|_| {}),
        render_annotations: true,
    }
}
