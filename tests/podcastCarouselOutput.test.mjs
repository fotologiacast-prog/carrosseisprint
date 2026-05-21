import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const readSource = (path) => readFileSync(resolve(root, path), 'utf8');

describe('podcast carousel output markers', () => {
  it('exports 4:5 Instagram portrait frames without the old blur treatment', () => {
    const app = readSource('App.tsx');
    const imageCard = readSource('components/ImageCard.tsx');

    assert.match(imageCard, /const OUTPUT_WIDTH\s*=\s*1080/);
    assert.match(imageCard, /const OUTPUT_HEIGHT\s*=\s*1350/);
    assert.match(app, /canvas\.width\s*=\s*video\.videoWidth/);
    assert.match(app, /canvas\.height\s*=\s*video\.videoHeight/);
    assert.match(imageCard, /canvas\.width\s*=\s*OUTPUT_WIDTH/);
    assert.match(imageCard, /canvas\.height\s*=\s*OUTPUT_HEIGHT/);
    assert.doesNotMatch(app, /blur\(10px\)/);
    assert.match(`${app}\n${imageCard}`, /sharpen|contrast|brightness/i);
  });

  it('uses two source videos for the split-screen podcast default mode', () => {
    const app = readSource('App.tsx');
    const types = readSource('types.ts');

    assert.match(app, /topVideoFile/);
    assert.match(app, /bottomVideoFile/);
    assert.match(app, /topVideoRef/);
    assert.match(app, /bottomVideoRef/);
    assert.match(app, /generateSplitFrame/);
    assert.match(types, /topFrame/);
    assert.match(types, /bottomFrame/);
  });

  it('previews generated prints in 4:5 portrait format', () => {
    const imageCard = readSource('components/ImageCard.tsx');
    const addCoverCard = readSource('components/AddCoverCard.tsx');

    assert.match(imageCard, /aspect-\[4\/5\]/);
    assert.match(addCoverCard, /aspect-\[4\/5\]/);
  });

  it('draws bottom text over a subtle lower readability layer', () => {
    const imageCard = readSource('components/ImageCard.tsx');

    assert.match(imageCard, /bottomTextGradient/);
    assert.match(imageCard, /strokeText/);
    assert.doesNotMatch(imageCard, /drawImage\(micIcon/);
  });

  it('adjusts horizontal focus by dragging directly on the preview image', () => {
    const imageCard = readSource('components/ImageCard.tsx');

    assert.match(imageCard, /handlePreviewPointerDown/);
    assert.match(imageCard, /handlePreviewPointerMove/);
    assert.match(imageCard, /handlePreviewPointerUp/);
    assert.match(imageCard, /setPointerCapture/);
    assert.match(imageCard, /startCropX\s*-\s*movementPercent/);
    assert.match(imageCard, /dragHalf/);
    assert.match(imageCard, /topCropPositionX/);
    assert.match(imageCard, /bottomCropPositionX/);
    assert.doesNotMatch(imageCard, /Math\.round\(value\)/);
    assert.doesNotMatch(imageCard, /Foco Horizontal/);
    assert.doesNotMatch(imageCard, /id=\{`crop-position-/);
  });

  it('renders the live split preview from both full source frames on canvas', () => {
    const imageCard = readSource('components/ImageCard.tsx');

    assert.match(imageCard, /topSourceImageRef/);
    assert.match(imageCard, /bottomSourceImageRef/);
    assert.match(imageCard, /drawSplitHalf/);
    assert.match(imageCard, /OUTPUT_HEIGHT \/ 2/);
    assert.match(imageCard, /<canvas ref=\{canvasRef\}/);
    assert.doesNotMatch(imageCard, /<img src=\{finalImageSrc\}/);
    assert.doesNotMatch(imageCard, /requestAnimationFrame/);
    assert.doesNotMatch(imageCard, /translate3d/);
    assert.doesNotMatch(imageCard, /scale\(1\.055\)/);
  });

  it('keeps lower caption text away from the side edges', () => {
    const imageCard = readSource('components/ImageCard.tsx');

    assert.match(imageCard, /textMaxWidth\s*=\s*canvas\.width\s*\*\s*0\.76/);
  });

  it('uses yellow 45px captions positioned in the selected split half', () => {
    const imageCard = readSource('components/ImageCard.tsx');
    const types = readSource('types.ts');

    assert.match(types, /textPosition:\s*'top'\s*\|\s*'bottom'/);
    assert.match(imageCard, /fontSize:\s*45/);
    assert.match(imageCard, /'#ffd84d'/);
    assert.match(imageCard, /image\.textPosition === 'top'/);
  });

  it('uses a thinner caption weight without changing the 45px size', () => {
    const imageCard = readSource('components/ImageCard.tsx');

    assert.match(imageCard, /`600 \$\{fontSize\}px Sora, sans-serif`/);
    assert.doesNotMatch(imageCard, /`800 \$\{fontSize\}px Sora, sans-serif`/);
  });

  it('regenerates top and bottom split frames independently per slide', () => {
    const app = readSource('App.tsx');
    const imageCard = readSource('components/ImageCard.tsx');

    assert.match(app, /handleRegenerateHalf/);
    assert.match(app, /setRegeneratingTarget\(\{ id: idToReplace, half \}\)/);
    assert.match(app, /half === 'top'/);
    assert.match(app, /topFrame:\s*topFrame\.dataUrl/);
    assert.match(app, /bottomFrame:\s*bottomFrame\.dataUrl/);
    assert.match(imageCard, /onRegenerateHalf\(image\.id, 'top'\)/);
    assert.match(imageCard, /onRegenerateHalf\(image\.id, 'bottom'\)/);
    assert.match(imageCard, /regeneratingHalf/);
  });

  it('exports and imports editable JSON projects with carousel state', () => {
    const app = readSource('App.tsx');
    const types = readSource('types.ts');

    assert.match(types, /interface CarouselProject/);
    assert.match(types, /projectType:\s*'podcast-carousel-project'/);
    assert.match(app, /createProjectPayload/);
    assert.match(app, /handleProjectUpload/);
    assert.match(app, /normalizeImportedImage/);
    assert.match(app, /accept="application\/json,\.json"/);
    assert.match(app, /projeto-carrossel-podcast\.json/);
    assert.match(app, /projeto-todos-os-carrosseis\.json/);
    assert.match(app, /Subir Projeto JSON/);
  });
});
