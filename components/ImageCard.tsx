import React, { useState, useEffect, useRef, useCallback } from 'react';
import type { GeneratedImage, LayoutMode } from '../types';
import { DownloadIcon, RefreshIcon, DeleteIcon, SearchIcon, SwapIcon } from './Icons';

const OUTPUT_WIDTH = 1080;
const OUTPUT_HEIGHT = 1350;
const HALF_HEIGHT = OUTPUT_HEIGHT / 2;
const CAPTION_YELLOW = '#ffd84d';

interface ImageCardProps {
    image: GeneratedImage;
    onUpdate: (
        id: string,
        fieldOrObj: keyof Omit<GeneratedImage, 'id'> | Partial<Omit<GeneratedImage, 'id'>>,
        value?: any
    ) => void;
    onRegenerateHalf: (id: string, half: SplitHalf) => void;
    regeneratingHalf: SplitHalf | null;
    onDelete: (id: string) => void;
    onOpenSearch: (id: string, half: SplitHalf) => void;
    onLayoutChange?: (id: string, nextLayout: LayoutMode) => void;
}

type SplitHalf = 'top' | 'bottom';

const ActionButton: React.FC<React.ButtonHTMLAttributes<HTMLButtonElement>> = ({ children, className, ...props }) => (
    <button
        className={`p-2 rounded-lg text-white backdrop-blur-md border transition-all duration-300 ease-in-out disabled:opacity-50 disabled:cursor-not-allowed ${className}`}
        {...props}
    >
        {children}
    </button>
);

const normalizeWord = (word: string) => word.replace(/[.,!?;:]/g, '').toLowerCase();
const clampCropX = (value: number) => Math.min(100, Math.max(0, value));

const applySubtleSharpen = (ctx: CanvasRenderingContext2D, width: number, height: number) => {
    const imageData = ctx.getImageData(0, 0, width, height);
    const { data } = imageData;
    const source = new Uint8ClampedArray(data);
    const strength = 0.08;

    for (let y = 1; y < height - 1; y++) {
        for (let x = 1; x < width - 1; x++) {
            const index = (y * width + x) * 4;

            for (let channel = 0; channel < 3; channel++) {
                const center = source[index + channel];
                const neighbors =
                    source[index - 4 + channel] +
                    source[index + 4 + channel] +
                    source[index - width * 4 + channel] +
                    source[index + width * 4 + channel];
                data[index + channel] = Math.max(0, Math.min(255, center + (center * 4 - neighbors) * strength));
            }
        }
    }

    ctx.putImageData(imageData, 0, 0);
};

const wrapText = (
    ctx: CanvasRenderingContext2D,
    text: string,
    maxWidth: number,
    fontSize: number,
    maxLines: number
) => {
    let effectiveFontSize = fontSize;
    let lines: string[] = [];

    while (effectiveFontSize >= 28) {
        ctx.font = `600 ${effectiveFontSize}px Sora, sans-serif`;
        const words = text.trim().split(/\s+/);
        const currentLines: string[] = [];
        let line = '';

        words.forEach((word) => {
            const testLine = line ? `${line} ${word}` : word;
            if (ctx.measureText(testLine).width > maxWidth && line) {
                currentLines.push(line);
                line = word;
            } else {
                line = testLine;
            }
        });

        if (line) currentLines.push(line);
        lines = currentLines;

        if (lines.length <= maxLines) break;
        effectiveFontSize -= 4;
    }

    return {
        lines: lines.slice(0, maxLines),
        fontSize: Math.max(28, effectiveFontSize),
    };
};

export const ImageCard: React.FC<ImageCardProps> = ({ image, onUpdate, onRegenerateHalf, regeneratingHalf, onDelete, onOpenSearch, onLayoutChange }) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const topSourceImageRef = useRef<HTMLImageElement | null>(null);
    const bottomSourceImageRef = useRef<HTMLImageElement | null>(null);
    const dragStateRef = useRef<{
        pointerId: number;
        startX: number;
        startCropX: number;
        previewWidth: number;
        dragHalf: SplitHalf;
    } | null>(null);
    const [finalImageSrc, setFinalImageSrc] = useState(image.finalImage);
    const [localTopCropX, setLocalTopCropX] = useState(image.topCropPositionX);
    const [localBottomCropX, setLocalBottomCropX] = useState(image.bottomCropPositionX);
    const [isDraggingFocus, setIsDraggingFocus] = useState(false);

    useEffect(() => {
        setLocalTopCropX(image.topCropPositionX);
        setLocalBottomCropX(image.bottomCropPositionX);
    }, [image.topCropPositionX, image.bottomCropPositionX]);

    const drawSplitHalf = (
        ctx: CanvasRenderingContext2D,
        sourceImage: HTMLImageElement,
        cropX: number,
        destY: number
    ) => {
        const outputRatio = OUTPUT_WIDTH / HALF_HEIGHT;
        const sourceRatio = sourceImage.naturalWidth / sourceImage.naturalHeight;
        let sx = 0;
        let sy = 0;
        let sWidth = sourceImage.naturalWidth;
        let sHeight = sourceImage.naturalHeight;

        if (sourceRatio > outputRatio) {
            sWidth = sourceImage.naturalHeight * outputRatio;
            sx = (sourceImage.naturalWidth - sWidth) * (clampCropX(cropX) / 100);
        } else {
            sHeight = sourceImage.naturalWidth / outputRatio;
            sy = (sourceImage.naturalHeight - sHeight) / 2;
        }

        ctx.drawImage(sourceImage, sx, sy, sWidth, sHeight, 0, destY, OUTPUT_WIDTH, HALF_HEIGHT);
    };

    const drawFullImage = (
        ctx: CanvasRenderingContext2D,
        sourceImage: HTMLImageElement,
        cropX: number
    ) => {
        const outputRatio = OUTPUT_WIDTH / OUTPUT_HEIGHT;
        const sourceRatio = sourceImage.naturalWidth / sourceImage.naturalHeight;
        let sx = 0;
        let sy = 0;
        let sWidth = sourceImage.naturalWidth;
        let sHeight = sourceImage.naturalHeight;

        if (sourceRatio > outputRatio) {
            sWidth = sourceImage.naturalHeight * outputRatio;
            sx = (sourceImage.naturalWidth - sWidth) * (clampCropX(cropX) / 100);
        } else {
            sHeight = sourceImage.naturalWidth / outputRatio;
            sy = (sourceImage.naturalHeight - sHeight) / 2;
        }

        ctx.drawImage(sourceImage, sx, sy, sWidth, sHeight, 0, 0, OUTPUT_WIDTH, OUTPUT_HEIGHT);
    };

    const drawSingleCaption = (
        ctx: CanvasRenderingContext2D,
        text: string,
        yOffset: number
    ) => {
        if (!text.trim()) return;

        const captionStyle = { fontSize: 45, color: CAPTION_YELLOW };
        const canvas = ctx.canvas;
        const fontSize = captionStyle.fontSize;
        const textMaxWidth = canvas.width * 0.76;
        const halfTop = yOffset;
        const halfBottom = halfTop + HALF_HEIGHT;
        const bottomPadding = HALF_HEIGHT * 0.12;
        const { lines } = wrapText(ctx, text, textMaxWidth, fontSize, 3);
        const lineHeight = fontSize * 1.16;
        const textBlockHeight = lines.length * lineHeight;
        const textStartY = halfBottom - bottomPadding - textBlockHeight + (lineHeight / 2);
        const overlayTop = Math.max(halfTop, textStartY - lineHeight * 1.45);

        const bottomTextGradient = ctx.createLinearGradient(0, overlayTop, 0, halfBottom);
        bottomTextGradient.addColorStop(0, 'rgba(0, 0, 0, 0)');
        bottomTextGradient.addColorStop(0.5, 'rgba(0, 0, 0, 0.12)');
        bottomTextGradient.addColorStop(1, 'rgba(0, 0, 0, 0.28)');
        ctx.fillStyle = bottomTextGradient;
        ctx.fillRect(0, overlayTop, OUTPUT_WIDTH, halfBottom - overlayTop);

        const normalFont = `600 ${fontSize}px Sora, sans-serif`;
        const strokeWidth = 5;

        ctx.textBaseline = 'middle';
        ctx.textAlign = 'left';
        ctx.lineJoin = 'round';
        ctx.miterLimit = 2;

        lines.forEach((currentLine, lineIndex) => {
            const words = currentLine.split(' ');
            const wordWidths = words.map((word) => {
                ctx.font = normalFont;
                return ctx.measureText(word).width;
            });
            const spaceWidth = ctx.measureText(' ').width;
            const lineWidth = wordWidths.reduce((sum, width) => sum + width, 0) + spaceWidth * Math.max(0, words.length - 1);
            let currentX = (OUTPUT_WIDTH - lineWidth) / 2;
            const lineY = textStartY + lineIndex * lineHeight;

            words.forEach((word, wordIndex) => {
                ctx.font = normalFont;
                ctx.lineWidth = strokeWidth;
                ctx.strokeStyle = 'rgba(0, 0, 0, 0.95)';
                ctx.fillStyle = captionStyle.color;
                ctx.strokeText(word, currentX, lineY);
                ctx.fillText(word, currentX, lineY);
                currentX += wordWidths[wordIndex] + spaceWidth;
            });
        });
    };

    const drawCaption = (ctx: CanvasRenderingContext2D) => {
        const textPosition = image.textPosition || 'bottom';

        if (textPosition === 'top' || textPosition === 'both') {
            const topText = image.text || '';
            if (topText.trim()) {
                drawSingleCaption(ctx, topText, 0);
            }
        }

        if (textPosition === 'bottom' || textPosition === 'both') {
            const bottomText = textPosition === 'both' ? (image.bottomText || '') : (image.text || '');
            if (bottomText.trim()) {
                drawSingleCaption(ctx, bottomText, HALF_HEIGHT);
            }
        }
    };

    const drawImageWithText = useCallback((commitFinal: boolean, topCropX: number, bottomCropX: number) => {
        if (!canvasRef.current) return;
        const canvas = canvasRef.current;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const currentLayout = image.layoutMode || 'split';
        const topSourceImage = topSourceImageRef.current;
        const bottomSourceImage = bottomSourceImageRef.current;

        const needsTop = ['split', 'topOnly', 'topDuplicated', 'bottomDuplicated'].includes(currentLayout);
        const needsBottom = ['split', 'bottomOnly', 'topDuplicated', 'bottomDuplicated'].includes(currentLayout);

        if (needsTop && (!topSourceImage || !topSourceImage.complete)) return;
        if (needsBottom && (!bottomSourceImage || !bottomSourceImage.complete)) return;

        canvas.width = OUTPUT_WIDTH;
        canvas.height = OUTPUT_HEIGHT;

        ctx.filter = 'contrast(1.035) brightness(1.01)';

        if (['split', 'topDuplicated', 'bottomDuplicated'].includes(currentLayout)) {
            if (topSourceImage) drawSplitHalf(ctx, topSourceImage, topCropX, 0);
            if (bottomSourceImage) drawSplitHalf(ctx, bottomSourceImage, bottomCropX, HALF_HEIGHT);
        } else if (currentLayout === 'topOnly') {
            if (topSourceImage) drawFullImage(ctx, topSourceImage, topCropX);
        } else if (currentLayout === 'bottomOnly') {
            if (bottomSourceImage) drawFullImage(ctx, bottomSourceImage, bottomCropX);
        }

        ctx.filter = 'none';
        applySubtleSharpen(ctx, OUTPUT_WIDTH, OUTPUT_HEIGHT);

        if (['split', 'topDuplicated', 'bottomDuplicated'].includes(currentLayout)) {
            ctx.strokeStyle = 'rgba(0, 0, 0, 0.72)';
            ctx.lineWidth = 4;
            ctx.beginPath();
            ctx.moveTo(0, HALF_HEIGHT);
            ctx.lineTo(OUTPUT_WIDTH, HALF_HEIGHT);
            ctx.stroke();
        }

        drawCaption(ctx);

        if (commitFinal) {
            const newFinalImage = canvas.toDataURL('image/jpeg', 0.94);
            setFinalImageSrc(newFinalImage);
            onUpdate(image.id, 'finalImage', newFinalImage);
        }
    }, [image.id, image.text, image.bottomText, image.textPosition, image.highlightedWords, image.layoutMode, onUpdate]);

    useEffect(() => {
        let topLoaded = false;
        let bottomLoaded = false;
        const topSourceImage = new Image();
        const bottomSourceImage = new Image();

        const checkAndDraw = () => {
            const needsTop = ['split', 'topOnly', 'topDuplicated', 'bottomDuplicated'].includes(currentLayout);
            const needsBottom = ['split', 'bottomOnly', 'topDuplicated', 'bottomDuplicated'].includes(currentLayout);

            const topReady = !needsTop || (topLoaded && image.topFrame);
            const bottomReady = !needsBottom || (bottomLoaded && image.bottomFrame);

            if (topReady && bottomReady) {
                if (needsTop) topSourceImageRef.current = topSourceImage;
                if (needsBottom) bottomSourceImageRef.current = bottomSourceImage;
                drawImageWithText(true, image.topCropPositionX, image.bottomCropPositionX);
            }
        };

        topSourceImage.onload = () => {
            topLoaded = true;
            checkAndDraw();
        };
        bottomSourceImage.onload = () => {
            bottomLoaded = true;
            checkAndDraw();
        };

        if (image.topFrame) {
            topSourceImage.src = image.topFrame;
        } else {
            topLoaded = true;
        }

        if (image.bottomFrame) {
            bottomSourceImage.src = image.bottomFrame;
        } else {
            bottomLoaded = true;
        }

        checkAndDraw();
    }, [drawImageWithText, image.bottomCropPositionX, image.bottomFrame, image.topCropPositionX, image.topFrame, image.layoutMode]);

    useEffect(() => {
        drawImageWithText(true, image.topCropPositionX, image.bottomCropPositionX);
    }, [drawImageWithText, image.fontSize, image.text, image.bottomText, image.textPosition, image.highlightedWords, image.topCropPositionX, image.bottomCropPositionX, image.layoutMode]);

    const handleDownload = () => {
        const link = document.createElement('a');
        link.href = finalImageSrc;
        const sanitizedTitle = image.title.replace(/[\s\W]+/g, '_') || `print`;
        link.download = `${sanitizedTitle}.jpg`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    };

    const handleDelete = () => {
        if (window.confirm('Tem certeza que deseja excluir este print? Esta ação não pode ser desfeita.')) {
            onDelete(image.id);
        }
    };

    const handleInvert = () => {
        const currentLayout = image.layoutMode || 'split';
        
        let nextLayout = currentLayout;
        if (currentLayout === 'topOnly') nextLayout = 'bottomOnly';
        else if (currentLayout === 'bottomOnly') nextLayout = 'topOnly';
        else if (currentLayout === 'topDuplicated') nextLayout = 'bottomDuplicated';
        else if (currentLayout === 'bottomDuplicated') nextLayout = 'topDuplicated';

        let nextTextPosition = image.textPosition || 'bottom';
        if (nextTextPosition === 'top') nextTextPosition = 'bottom';
        else if (nextTextPosition === 'bottom') nextTextPosition = 'top';

        let nextText = image.text;
        let nextBottomText = image.bottomText;
        if (image.textPosition === 'both') {
            nextText = image.bottomText || '';
            nextBottomText = image.text || '';
        }

        onUpdate(image.id, {
            topFrame: image.bottomFrame,
            bottomFrame: image.topFrame,
            topCropPositionX: image.bottomCropPositionX,
            bottomCropPositionX: image.topCropPositionX,
            topTimestamp: image.bottomTimestamp,
            bottomTimestamp: image.topTimestamp,
            text: nextText,
            bottomText: nextBottomText,
            textPosition: nextTextPosition,
            layoutMode: nextLayout,
        });
    };

    const handleLayoutToggle = (type: 'split' | 'only' | 'duplicated') => {
        if (!onLayoutChange) return;

        const currentLayout = image.layoutMode || 'split';
        const hasTop = !!image.topFrame;
        const hasBottom = !!image.bottomFrame;

        if (type === 'split') {
            if (hasTop && hasBottom) {
                onLayoutChange(image.id, 'split');
            }
        } else if (type === 'only') {
            if (currentLayout === 'topOnly' && hasBottom) {
                onLayoutChange(image.id, 'bottomOnly');
            } else if (currentLayout === 'bottomOnly' && hasTop) {
                onLayoutChange(image.id, 'topOnly');
            } else {
                onLayoutChange(image.id, hasTop ? 'topOnly' : 'bottomOnly');
            }
        } else if (type === 'duplicated') {
            if (currentLayout === 'topDuplicated' && hasBottom) {
                onLayoutChange(image.id, 'bottomDuplicated');
            } else if (currentLayout === 'bottomDuplicated' && hasTop) {
                onLayoutChange(image.id, 'topDuplicated');
            } else {
                onLayoutChange(image.id, hasTop ? 'topDuplicated' : 'bottomDuplicated');
            }
        }
    };

    const handleHighlight = () => {
        if (!textareaRef.current) return;
        const textarea = textareaRef.current;
        const selection = textarea.value.substring(textarea.selectionStart, textarea.selectionEnd);
        const trimmedSelection = normalizeWord(selection.trim());
        if (trimmedSelection && trimmedSelection.length > 0) {
            const newWords = trimmedSelection.split(/\s+/);
            let updatedHighlights = [...(image.highlightedWords || [])];
            let changed = false;

            newWords.forEach(w => {
                if (updatedHighlights.includes(w)) {
                    updatedHighlights = updatedHighlights.filter(hw => hw !== w);
                    changed = true;
                } else {
                    updatedHighlights.push(w);
                    changed = true;
                }
            });

            if (changed) {
                onUpdate(image.id, 'highlightedWords', updatedHighlights);
            }
        }
    };

    const getCropXFromPointer = (clientX: number) => {
        if (!dragStateRef.current) return 50;
        const { startX, startCropX, previewWidth } = dragStateRef.current;
        const movementPercent = ((clientX - startX) / previewWidth) * 100;
        return clampCropX(startCropX - movementPercent);
    };

    const commitCropX = (newCropX: number, dragHalf: SplitHalf) => {
        const nextCropX = clampCropX(newCropX);
        const nextTopCropX = dragHalf === 'top' ? nextCropX : localTopCropX;
        const nextBottomCropX = dragHalf === 'bottom' ? nextCropX : localBottomCropX;

        setLocalTopCropX(nextTopCropX);
        setLocalBottomCropX(nextBottomCropX);
        onUpdate(image.id, dragHalf === 'top' ? 'topCropPositionX' : 'bottomCropPositionX', nextCropX);
        drawImageWithText(true, nextTopCropX, nextBottomCropX);
    };

    const handlePreviewPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
        if (isLoading || e.button !== 0 || (e.target as HTMLElement).closest('button')) return;

        const rect = e.currentTarget.getBoundingClientRect();
        const clickY = e.clientY - rect.top;
        const currentLayout = image.layoutMode || 'split';

        let dragHalf: SplitHalf = 'top';
        if (['split', 'topDuplicated', 'bottomDuplicated'].includes(currentLayout)) {
            dragHalf = clickY < rect.height / 2 ? 'top' : 'bottom';
        } else if (currentLayout === 'topOnly') {
            dragHalf = 'top';
        } else if (currentLayout === 'bottomOnly') {
            dragHalf = 'bottom';
        }

        dragStateRef.current = {
            pointerId: e.pointerId,
            startX: e.clientX,
            startCropX: dragHalf === 'top' ? localTopCropX : localBottomCropX,
            previewWidth: Math.max(1, rect.width),
            dragHalf,
        };
        e.currentTarget.setPointerCapture(e.pointerId);
        setIsDraggingFocus(true);
    };

    const handlePreviewPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
        if (!dragStateRef.current || dragStateRef.current.pointerId !== e.pointerId) return;
        const nextCropX = getCropXFromPointer(e.clientX);
        const { dragHalf } = dragStateRef.current;
        const nextTopCropX = dragHalf === 'top' ? nextCropX : localTopCropX;
        const nextBottomCropX = dragHalf === 'bottom' ? nextCropX : localBottomCropX;
        setLocalTopCropX(nextTopCropX);
        setLocalBottomCropX(nextBottomCropX);
        drawImageWithText(false, nextTopCropX, nextBottomCropX);
    };

    const handlePreviewPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
        if (!dragStateRef.current || dragStateRef.current.pointerId !== e.pointerId) return;

        const nextCropX = getCropXFromPointer(e.clientX);
        const { dragHalf } = dragStateRef.current;
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
        }
        dragStateRef.current = null;
        setIsDraggingFocus(false);
        commitCropX(nextCropX, dragHalf);
    };

    const handlePreviewPointerCancel = (e: React.PointerEvent<HTMLDivElement>) => {
        if (!dragStateRef.current || dragStateRef.current.pointerId !== e.pointerId) return;

        dragStateRef.current = null;
        setIsDraggingFocus(false);
        setLocalTopCropX(image.topCropPositionX);
        setLocalBottomCropX(image.bottomCropPositionX);
        drawImageWithText(false, image.topCropPositionX, image.bottomCropPositionX);
    };

    const isLoading = !!regeneratingHalf;
    const currentLayout = image.layoutMode || 'split';
    const showTopControls = !!image.topFrame && ['split', 'topOnly', 'topDuplicated', 'bottomDuplicated'].includes(currentLayout);
    const showBottomControlsInTopRight = !!image.bottomFrame && currentLayout === 'bottomOnly';
    const showBottomControlsInMiddle = !!image.bottomFrame && ['split', 'topDuplicated', 'bottomDuplicated'].includes(currentLayout);

    return (
        <div className="bg-black/40 backdrop-blur-2xl rounded-2xl overflow-hidden shadow-2xl border border-white/10 flex flex-col">
            <div
                className={`relative group aspect-[4/5] touch-pan-y select-none overflow-hidden ${isLoading ? 'cursor-wait' : isDraggingFocus ? 'cursor-grabbing' : 'cursor-grab'}`}
                onPointerDown={handlePreviewPointerDown}
                onPointerMove={handlePreviewPointerMove}
                onPointerUp={handlePreviewPointerUp}
                onPointerCancel={handlePreviewPointerCancel}
                role="button"
                tabIndex={0}
                aria-label="Arraste a metade superior ou inferior para ajustar o enquadramento"
                title="Arraste a metade superior ou inferior para ajustar o enquadramento"
            >
                <canvas ref={canvasRef} className="w-full h-full object-cover pointer-events-none" />

                <div className="absolute inset-0 bg-gradient-to-t from-black/50 to-transparent opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none"></div>

                {/* Ações globais no canto superior esquerdo */}
                <div className="absolute top-3 left-3 flex items-center gap-2 opacity-0 group-hover:opacity-100 transition-opacity z-10">
                    <ActionButton
                        onClick={handleDelete}
                        disabled={isLoading}
                        title="Excluir Print"
                        className="bg-red-500/20 border-red-400/30 hover:bg-red-500/40"
                    >
                        <DeleteIcon className="w-5 h-5" />
                    </ActionButton>
                    <ActionButton
                        onClick={handleInvert}
                        disabled={isLoading}
                        title="Inverter Posições (Subir/Descer)"
                        className="bg-cyan-500/20 border-cyan-400/30 hover:bg-cyan-500/40"
                    >
                        <SwapIcon className="w-5 h-5" />
                    </ActionButton>
                    <ActionButton
                        onClick={handleDownload}
                        disabled={isLoading}
                        title="Baixar Imagem"
                        className="bg-green-500/20 border-green-400/30 hover:bg-green-500/40"
                    >
                        <DownloadIcon className="w-5 h-5" />
                    </ActionButton>
                </div>

                {/* Ações do frame ativo no canto superior direito */}
                {showTopControls && (
                    <div className="absolute top-3 right-3 flex items-center gap-2 opacity-0 group-hover:opacity-100 transition-opacity z-10">
                        <ActionButton
                            onClick={() => onRegenerateHalf(image.id, 'top')}
                            disabled={isLoading}
                            title="Trocar Cima (Aleatório)"
                            className="bg-blue-500/20 border-blue-400/30 hover:bg-blue-500/40"
                        >
                            <RefreshIcon className={`w-5 h-5 ${regeneratingHalf === 'top' ? 'animate-spin' : ''}`} />
                        </ActionButton>
                        <ActionButton
                            onClick={() => onOpenSearch(image.id, 'top')}
                            disabled={isLoading}
                            title="Busca Rápida de Frame (Cima)"
                            className="bg-purple-500/20 border-purple-400/30 hover:bg-purple-500/40"
                        >
                            <SearchIcon className="w-5 h-5" />
                        </ActionButton>
                    </div>
                )}

                {showBottomControlsInTopRight && (
                    <div className="absolute top-3 right-3 flex items-center gap-2 opacity-0 group-hover:opacity-100 transition-opacity z-10">
                        <ActionButton
                            onClick={() => onRegenerateHalf(image.id, 'bottom')}
                            disabled={isLoading}
                            title="Trocar Baixo (Aleatório)"
                            className="bg-blue-500/20 border-blue-400/30 hover:bg-blue-500/40"
                        >
                            <RefreshIcon className={`w-5 h-5 ${regeneratingHalf === 'bottom' ? 'animate-spin' : ''}`} />
                        </ActionButton>
                        <ActionButton
                            onClick={() => onOpenSearch(image.id, 'bottom')}
                            disabled={isLoading}
                            title="Busca Rápida de Frame (Baixo)"
                            className="bg-purple-500/20 border-purple-400/30 hover:bg-purple-500/40"
                        >
                            <SearchIcon className="w-5 h-5" />
                        </ActionButton>
                    </div>
                )}

                {showBottomControlsInMiddle && (
                    <div className="absolute top-[calc(50%+12px)] right-3 flex items-center gap-2 opacity-0 group-hover:opacity-100 transition-opacity z-10">
                        <ActionButton
                            onClick={() => onRegenerateHalf(image.id, 'bottom')}
                            disabled={isLoading}
                            title="Trocar Baixo (Aleatório)"
                            className="bg-blue-500/20 border-blue-400/30 hover:bg-blue-500/40"
                        >
                            <RefreshIcon className={`w-5 h-5 ${regeneratingHalf === 'bottom' ? 'animate-spin' : ''}`} />
                        </ActionButton>
                        <ActionButton
                            onClick={() => onOpenSearch(image.id, 'bottom')}
                            disabled={isLoading}
                            title="Busca Rápida de Frame (Baixo)"
                            className="bg-purple-500/20 border-purple-400/30 hover:bg-purple-500/40"
                        >
                            <SearchIcon className="w-5 h-5" />
                        </ActionButton>
                    </div>
                )}

                {isLoading && (
                     <div className="absolute inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-center">
                        <svg className="animate-spin h-8 w-8 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                        </svg>
                    </div>
                )}
            </div>
            <div className="p-4 flex-grow flex flex-col space-y-4">
                <input
                    type="text"
                    value={image.title}
                    onChange={(e) => onUpdate(image.id, 'title', e.target.value)}
                    className="w-full bg-black/30 text-white font-semibold text-center rounded-lg p-2 border border-white/10 focus:outline-none focus:ring-2 focus:ring-[#00adef] transition"
                    placeholder="Digite o título do print..."
                    disabled={isLoading}
                />
                {image.textPosition === 'both' ? (
                    <div className="flex flex-col space-y-3">
                        <div className="space-y-1">
                            <label className="text-[10px] text-gray-400 font-semibold uppercase tracking-wider">Fala de Cima</label>
                            <textarea
                                placeholder="Texto da fala de cima..."
                                value={image.text}
                                onChange={(e) => onUpdate(image.id, 'text', e.target.value)}
                                className="w-full bg-black/30 text-white rounded-xl p-2 border border-white/10 focus:outline-none focus:ring-2 focus:ring-[#00adef] transition font-mono text-sm"
                                rows={2}
                                disabled={isLoading}
                            />
                        </div>
                        <div className="space-y-1">
                            <label className="text-[10px] text-gray-400 font-semibold uppercase tracking-wider">Fala de Baixo</label>
                            <textarea
                                placeholder="Texto da fala de baixo..."
                                value={image.bottomText || ''}
                                onChange={(e) => onUpdate(image.id, 'bottomText', e.target.value)}
                                className="w-full bg-black/30 text-white rounded-xl p-2 border border-white/10 focus:outline-none focus:ring-2 focus:ring-[#00adef] transition font-mono text-sm"
                                rows={2}
                                disabled={isLoading}
                            />
                        </div>
                    </div>
                ) : (
                    <textarea
                        ref={textareaRef}
                        onMouseUp={handleHighlight}
                        onTouchEnd={handleHighlight}
                        placeholder={image.textPosition === 'top' ? "Texto da fala de cima..." : "Texto da fala de baixo..."}
                        value={image.text}
                        onChange={(e) => {
                            if (image.highlightedWords && image.highlightedWords.length > 0) {
                                onUpdate(image.id, 'highlightedWords', []);
                            }
                            onUpdate(image.id, 'text', e.target.value)
                        }}
                        className="w-full bg-black/30 text-white rounded-2xl p-2 border border-white/10 focus:outline-none focus:ring-2 focus:ring-[#00adef] transition font-mono"
                        rows={3}
                        disabled={isLoading}
                    />
                )}
                <div className="space-y-1.5">
                    <label className="text-[10px] text-gray-400 font-semibold uppercase tracking-wider">Layout do Print</label>
                    <div className={`grid gap-2 ${image.topFrame && image.bottomFrame ? 'grid-cols-3' : 'grid-cols-2'}`}>
                        {image.topFrame && image.bottomFrame && (
                            <button
                                type="button"
                                onClick={() => handleLayoutToggle('split')}
                                className={`rounded-lg border px-2 py-2.5 text-[11px] font-semibold transition ${currentLayout === 'split' ? 'border-[#00adef] bg-[#00adef]/20 text-[#00adef]' : 'border-white/10 bg-black/30 text-gray-300 hover:bg-black/40'}`}
                                disabled={isLoading}
                            >
                                Split 50/50
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={() => handleLayoutToggle('only')}
                            className={`rounded-lg border px-2 py-2.5 text-[11px] font-semibold transition ${['topOnly', 'bottomOnly'].includes(currentLayout) ? 'border-[#00adef] bg-[#00adef]/20 text-[#00adef]' : 'border-white/10 bg-black/30 text-gray-300 hover:bg-black/40'}`}
                            disabled={isLoading}
                        >
                            {currentLayout === 'topOnly' 
                                ? 'Tela Cheia (Cima)' 
                                : currentLayout === 'bottomOnly' 
                                    ? 'Tela Cheia (Baixo)' 
                                    : 'Tela Cheia'}
                        </button>
                        <button
                            type="button"
                            onClick={() => handleLayoutToggle('duplicated')}
                            className={`rounded-lg border px-2 py-2.5 text-[11px] font-semibold transition ${['topDuplicated', 'bottomDuplicated'].includes(currentLayout) ? 'border-[#00adef] bg-[#00adef]/20 text-[#00adef]' : 'border-white/10 bg-black/30 text-gray-300 hover:bg-black/40'}`}
                            disabled={isLoading}
                        >
                            {currentLayout === 'topDuplicated' 
                                ? 'Mesma Câmera (Cima)' 
                                : currentLayout === 'bottomDuplicated' 
                                    ? 'Mesma Câmera (Baixo)' 
                                    : 'Mesma Câmera'}
                        </button>
                    </div>
                </div>
                <div className="grid grid-cols-3 gap-2 pt-1">
                    <button
                        type="button"
                        onClick={() => onUpdate(image.id, 'textPosition', 'top')}
                        className={`rounded-lg border py-2 text-center text-[10px] sm:text-xs font-semibold transition ${image.textPosition === 'top' ? 'border-[#ffd84d] bg-[#ffd84d]/20 text-[#ffd84d]' : 'border-white/10 bg-black/30 text-gray-300 hover:bg-black/40'}`}
                        disabled={isLoading}
                    >
                        Fala Cima
                    </button>
                    <button
                        type="button"
                        onClick={() => onUpdate(image.id, 'textPosition', 'bottom')}
                        className={`rounded-lg border py-2 text-center text-[10px] sm:text-xs font-semibold transition ${image.textPosition === 'bottom' ? 'border-[#ffd84d] bg-[#ffd84d]/20 text-[#ffd84d]' : 'border-white/10 bg-black/30 text-gray-300 hover:bg-black/40'}`}
                        disabled={isLoading}
                    >
                        Fala Baixo
                    </button>
                    <button
                        type="button"
                        onClick={() => onUpdate(image.id, 'textPosition', 'both')}
                        className={`rounded-lg border py-2 text-center text-[10px] sm:text-xs font-semibold transition ${image.textPosition === 'both' ? 'border-[#ffd84d] bg-[#ffd84d]/20 text-[#ffd84d]' : 'border-white/10 bg-black/30 text-gray-300 hover:bg-black/40'}`}
                        disabled={isLoading}
                    >
                        Ambas Falas
                    </button>
                </div>
                {/* Botões de trocar cima/baixo removidos daqui e colocados sobre a imagem */}
                <div className="text-xs text-gray-400">
                    Texto fixo em amarelo, tamanho 45, com peso mais fino.
                </div>
            </div>
        </div>
    );
};
