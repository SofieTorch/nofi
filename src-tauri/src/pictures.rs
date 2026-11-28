//! Pictures sent to the window: PNGs compressed quickly (they're shown once, and never kept).

/// A picture's pixels (RGBA, opaque: drawn on white, so premultiplied or not alike) as a PNG,
/// compressed quickly. (Handed over as they are: the app's own code isn't optimised while it's
/// developed, and going over each pixel there took longer than compressing them.)
pub fn png(width: u32, height: u32, rgba: &[u8]) -> Option<Vec<u8>> {
    let mut out = Vec::new();
    {
        let mut encoder = png::Encoder::new(&mut out, width, height);
        encoder.set_color(png::ColorType::Rgba);
        encoder.set_depth(png::BitDepth::Eight);
        encoder.set_compression(png::Compression::Fast);
        let mut writer = encoder.write_header().ok()?;
        writer.write_image_data(rgba).ok()?;
    }
    Some(out)
}
