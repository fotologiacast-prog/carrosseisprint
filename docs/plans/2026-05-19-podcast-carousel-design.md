# Podcast Carousel Design

## Goal

Adapt the existing thumbnail generator into a podcast carousel print generator for Instagram portrait posts.

## Approved Direction

Use Instagram 4:5 portrait output at 1080x1350. Extract sharp, readable video frames instead of blurred backgrounds. Apply a very light sharpening treatment so the exported print looks crisp without looking artificial.

Text should sit near the bottom of the image, directly over the print. Add a very subtle dark layer only behind the lower text area to preserve readability, then render the text with a light stroke and no shadow.

## UI Changes

Update copy from blurred thumbnails / 9:16 covers to podcast carousel prints / 4:5 Instagram portrait. Preserve the existing workflow: upload a sample video, generate one print, add more prints as needed, refocus horizontal crop, edit text, highlight selected words, and download individually or as a zip.

## Rendering Changes

- Canvas output: 1080x1350.
- Preview cards: 4:5 aspect ratio.
- Frame treatment: remove blur and apply light sharpening.
- Text treatment: bottom-aligned text block, white fill, thin stroke, highlighted words in the selected color.
- Readability layer: subtle bottom gradient only around the text area.

## Constraints

Keep changes scoped to the current React/Vite app. Avoid adding runtime dependencies.
