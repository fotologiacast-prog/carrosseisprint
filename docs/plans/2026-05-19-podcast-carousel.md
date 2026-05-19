# Podcast Carousel Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Convert the generator from 9:16 blurred thumbnails into 4:5 Instagram podcast carousel prints with sharp frames and bottom text.

**Architecture:** Keep the current React component structure. Update canvas extraction in `App.tsx`, final canvas composition in `components/ImageCard.tsx`, and preview aspect ratios/copy in the related components.

**Tech Stack:** React 19, Vite, TypeScript, Canvas 2D API, Node built-in test runner for static regression checks.

---

### Task 1: Regression Test

**Files:**
- Create: `tests/podcastCarouselOutput.test.mjs`
- Modify: `package.json`

**Steps:**
1. Add a Node test that reads source files and asserts the required rendering markers:
   - `canvas.height = 1350`
   - no old `blur(10px)` frame treatment
   - preview/add card use `aspect-[4/5]`
   - `ImageCard` uses `strokeText`
   - `ImageCard` includes a subtle bottom overlay marker
2. Add `npm test` script using `node --test`.
3. Run `npm test` and confirm it fails against the current 9:16/blurred implementation.

### Task 2: Canvas Extraction

**Files:**
- Modify: `App.tsx`

**Steps:**
1. Change output dimensions to 1080x1350.
2. Replace blur extraction with sharp frame extraction.
3. Apply a very light sharpening canvas filter when drawing the source video frame.
4. Update copy and zip filename for podcast carousel prints.

### Task 3: Text Composition

**Files:**
- Modify: `components/ImageCard.tsx`

**Steps:**
1. Remove central box and microphone composition from the final canvas render.
2. Draw a subtle bottom dark gradient before text.
3. Place wrapped text in the lower area.
4. Use `strokeText` before `fillText`, preserving highlighted words.
5. Tune font size defaults/ranges for 1080x1350 output.

### Task 4: Preview Cards

**Files:**
- Modify: `components/ImageCard.tsx`
- Modify: `components/AddCoverCard.tsx`

**Steps:**
1. Update previews from 9:16 to 4:5.
2. Update labels from "capa" to "print" where it improves clarity.

### Task 5: Verification

**Files:**
- All modified files.

**Steps:**
1. Run `npm test`.
2. Run `npm run build`.
3. If useful, start Vite and inspect the UI locally.
