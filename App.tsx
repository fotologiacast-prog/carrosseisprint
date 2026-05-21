import React, { useState, useRef, useCallback } from 'react';
import type { GeneratedImage, Carousel, LayoutMode, CarouselProject } from './types';
import { FileUploader } from './components/FileUploader';
import { ImageCard } from './components/ImageCard';
import { Button } from './components/Button';
import { Loader } from './components/Loader';
import { AddCoverCard } from './components/AddCoverCard';
import { QuickFrameSearchModal } from './components/QuickFrameSearchModal';
import JSZip from 'jszip';

type CapturedFrame = {
    dataUrl: string;
    duration: number;
    timestamp: number;
};

type SplitHalf = 'top' | 'bottom';

const DEFAULT_TEXT_COLOR = '#ffd84d';
const PROJECT_TYPE: CarouselProject['projectType'] = 'podcast-carousel-project';
const PROJECT_VERSION = 1;

const sanitizeFileName = (value: string, fallback: string) => {
    const sanitized = value.trim().replace(/[\s\W]+/g, '_');
    return sanitized || fallback;
};

const clampPercent = (value: unknown, fallback: number) => {
    return typeof value === 'number' && Number.isFinite(value)
        ? Math.min(100, Math.max(0, value))
        : fallback;
};

const isLayoutMode = (value: unknown): value is LayoutMode => (
    value === 'split' ||
    value === 'topOnly' ||
    value === 'bottomOnly' ||
    value === 'topDuplicated' ||
    value === 'bottomDuplicated'
);

const isTextPosition = (value: unknown): value is GeneratedImage['textPosition'] => (
    value === 'top' || value === 'bottom' || value === 'both'
);

const inferLayoutMode = (topFrame: string, bottomFrame: string): LayoutMode => {
    if (topFrame && bottomFrame) return 'split';
    if (topFrame) return 'topOnly';
    return 'bottomOnly';
};

const normalizeImportedImage = (image: any, index: number): GeneratedImage | null => {
    if (!image || typeof image !== 'object') return null;

    const topFrame = typeof image.topFrame === 'string' ? image.topFrame : '';
    const bottomFrame = typeof image.bottomFrame === 'string' ? image.bottomFrame : '';
    if (!topFrame && !bottomFrame) return null;

    return {
        id: typeof image.id === 'string' && image.id ? image.id : `imported-${Date.now()}-${index}`,
        topFrame,
        bottomFrame,
        finalImage: typeof image.finalImage === 'string' ? image.finalImage : '',
        text: typeof image.text === 'string' ? image.text : '',
        bottomText: typeof image.bottomText === 'string' ? image.bottomText : undefined,
        highlightedWords: Array.isArray(image.highlightedWords)
            ? image.highlightedWords.filter((word: unknown): word is string => typeof word === 'string')
            : [],
        fontSize: typeof image.fontSize === 'number' && Number.isFinite(image.fontSize) ? image.fontSize : 45,
        topCropPositionX: clampPercent(image.topCropPositionX, 50),
        bottomCropPositionX: clampPercent(image.bottomCropPositionX, 50),
        textPosition: isTextPosition(image.textPosition) ? image.textPosition : 'bottom',
        topTimestamp: typeof image.topTimestamp === 'number' && Number.isFinite(image.topTimestamp) ? image.topTimestamp : 0,
        bottomTimestamp: typeof image.bottomTimestamp === 'number' && Number.isFinite(image.bottomTimestamp) ? image.bottomTimestamp : 0,
        title: typeof image.title === 'string' && image.title.trim() ? image.title : `Print ${String(index + 1).padStart(2, '0')}`,
        layoutMode: isLayoutMode(image.layoutMode) ? image.layoutMode : inferLayoutMode(topFrame, bottomFrame),
    };
};

const normalizeImportedCarousel = (carousel: any, index: number): Carousel => {
    const images = Array.isArray(carousel?.images)
        ? carousel.images
            .map((image: unknown, imageIndex: number) => normalizeImportedImage(image, imageIndex))
            .filter((image: GeneratedImage | null): image is GeneratedImage => Boolean(image))
        : [];

    return {
        id: typeof carousel?.id === 'string' && carousel.id ? carousel.id : `imported-carousel-${Date.now()}-${index}`,
        name: typeof carousel?.name === 'string' && carousel.name.trim() ? carousel.name : `Carrossel ${index + 1}`,
        images,
    };
};

const App: React.FC = () => {
    const [topVideoFile, setTopVideoFile] = useState<File | null>(null);
    const [bottomVideoFile, setBottomVideoFile] = useState<File | null>(null);
    const [isProcessing, setIsProcessing] = useState<boolean>(false);
    const [isUploadExpanded, setIsUploadExpanded] = useState<boolean>(false);

    // Suporte a múltiplos carrosséis
    const [carousels, setCarousels] = useState<Carousel[]>([
        { id: 'default', name: 'Carrossel 1', images: [] }
    ]);
    const [activeCarouselId, setActiveCarouselId] = useState<string>('default');
    const [selectedCarouselId, setSelectedCarouselId] = useState<string | null>(null);

    const [error, setError] = useState<string | null>(null);
    const [regeneratingTarget, setRegeneratingTarget] = useState<{ id: string; half: SplitHalf } | null>(null);
    const [activeSearchTarget, setActiveSearchTarget] = useState<{ id: string; half: SplitHalf } | null>(null);
    const [isZipping, setIsZipping] = useState<boolean>(false);
    const [isAddingCover, setIsAddingCover] = useState<boolean>(false);

    const topVideoRef = useRef<HTMLVideoElement>(null);
    const bottomVideoRef = useRef<HTMLVideoElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);

    // Carrossel ativo e imagens derivadas
    const activeCarousel = carousels.find(c => c.id === activeCarouselId) || carousels[0];
    const generatedImages = activeCarousel.images;

    const createProjectPayload = useCallback((
        targetCarousels = carousels,
        targetActiveCarouselId = activeCarouselId,
        targetSelectedCarouselId = selectedCarouselId,
    ): CarouselProject => ({
        projectType: PROJECT_TYPE,
        version: PROJECT_VERSION,
        exportedAt: new Date().toISOString(),
        activeCarouselId: targetActiveCarouselId,
        selectedCarouselId: targetSelectedCarouselId,
        carousels: targetCarousels,
    }), [activeCarouselId, carousels, selectedCarouselId]);

    const downloadProjectJson = useCallback((project: CarouselProject, fileName: string) => {
        const blob = new Blob([JSON.stringify(project, null, 2)], { type: 'application/json' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = fileName;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(link.href);
    }, []);

    const handleDownloadProject = useCallback((scope: 'active' | 'all' = 'all') => {
        const project = scope === 'active'
            ? createProjectPayload([activeCarousel], activeCarousel.id, activeCarousel.id)
            : createProjectPayload();
        const baseName = scope === 'active'
            ? sanitizeFileName(activeCarousel.name, 'carrossel')
            : 'todos-os-carrosseis';

        downloadProjectJson(project, `${baseName}-projeto.json`);
    }, [activeCarousel, createProjectPayload, downloadProjectJson]);

    const handleProjectUpload = useCallback(async (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (!file) return;

        setError(null);

        try {
            const parsed = JSON.parse(await file.text());
            if (parsed?.projectType !== PROJECT_TYPE || !Array.isArray(parsed.carousels)) {
                throw new Error('Arquivo de projeto inválido.');
            }

            const importedCarousels = parsed.carousels.map(normalizeImportedCarousel);
            const nextCarousels = importedCarousels.length > 0
                ? importedCarousels
                : [{ id: 'default', name: 'Carrossel 1', images: [] }];
            const importedActiveId = typeof parsed.activeCarouselId === 'string'
                && nextCarousels.some(carousel => carousel.id === parsed.activeCarouselId)
                    ? parsed.activeCarouselId
                    : nextCarousels[0].id;
            const importedSelectedId = typeof parsed.selectedCarouselId === 'string'
                && nextCarousels.some(carousel => carousel.id === parsed.selectedCarouselId)
                    ? parsed.selectedCarouselId
                    : importedActiveId;

            setCarousels(nextCarousels);
            setActiveCarouselId(importedActiveId);
            setSelectedCarouselId(importedSelectedId);
            setIsUploadExpanded(false);
        } catch (err) {
            console.error('Error importing project:', err);
            setError('Não foi possível importar o projeto JSON. Confira se o arquivo foi baixado por este gerador.');
        }
    }, []);

    // Setter compatível para as imagens do carrossel ativo
    const setGeneratedImages = useCallback((
        newImagesOrFn: GeneratedImage[] | ((prev: GeneratedImage[]) => GeneratedImage[])
    ) => {
        setCarousels(prevCarousels => prevCarousels.map(c => {
            if (c.id === activeCarouselId) {
                const nextImages = typeof newImagesOrFn === 'function' 
                    ? newImagesOrFn(c.images) 
                    : newImagesOrFn;
                return { ...c, images: nextImages };
            }
            return c;
        }));
    }, [activeCarouselId]);

    const captureFrame = useCallback((file: File, video: HTMLVideoElement, timestamp?: number): Promise<CapturedFrame> => {
        if (!canvasRef.current) {
            return Promise.reject(new Error('Canvas não está disponível.'));
        }

        const canvas = canvasRef.current;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
            return Promise.reject(new Error('Não foi possível preparar o canvas.'));
        }

        const videoUrl = URL.createObjectURL(file);

        return new Promise<CapturedFrame>((resolve, reject) => {
            const cleanup = () => {
                if (video.src.startsWith('blob:')) {
                    URL.revokeObjectURL(video.src);
                }
                video.removeAttribute('src');
                video.load();
            };

            const onSeeked = () => {
                video.removeEventListener('seeked', onSeeked);
                video.removeEventListener('error', onError);

                try {
                    canvas.width = video.videoWidth;
                    canvas.height = video.videoHeight;
                    ctx.filter = 'contrast(1.035) brightness(1.01)';
                    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
                    ctx.filter = 'none';
                    const dataUrl = canvas.toDataURL('image/jpeg', 0.95);
                    ctx.clearRect(0, 0, canvas.width, canvas.height);
                    resolve({
                        dataUrl,
                        duration: video.duration,
                        timestamp: video.currentTime,
                    });
                } catch (err) {
                    reject(err);
                } finally {
                    cleanup();
                }
            };

            const onLoadedMetadata = () => {
                video.removeEventListener('loadedmetadata', onLoadedMetadata);
                const fallbackTimestamp = video.duration / 2;
                const targetTimestamp = Math.min(
                    Math.max(0, timestamp ?? fallbackTimestamp),
                    Math.max(0, video.duration - 0.05)
                );
                video.currentTime = Number.isFinite(targetTimestamp) ? targetTimestamp : 0;
            };

            const onError = () => {
                video.removeEventListener('loadedmetadata', onLoadedMetadata);
                video.removeEventListener('seeked', onSeeked);
                cleanup();
                reject(new Error('Falha ao carregar um dos vídeos.'));
            };

            video.addEventListener('loadedmetadata', onLoadedMetadata, { once: true });
            video.addEventListener('seeked', onSeeked, { once: true });
            video.addEventListener('error', onError, { once: true });
            video.src = videoUrl;
        });
    }, []);

    const handleAddCarousel = useCallback(() => {
        const nextId = `${Date.now()}`;
        const nextName = `Carrossel ${carousels.length + 1}`;
        setCarousels(prev => [...prev, { id: nextId, name: nextName, images: [] }]);
    }, [carousels.length]);

    const handleRenameCarousel = useCallback((id: string, newName: string) => {
        setCarousels(prev => prev.map(c => c.id === id ? { ...c, name: newName } : c));
    }, []);

    const handleDeleteCarousel = useCallback((id: string) => {
        if (carousels.length <= 1) {
            setCarousels([{ id: 'default', name: 'Carrossel 1', images: [] }]);
            setActiveCarouselId('default');
            setSelectedCarouselId(null);
            return;
        }
        const indexToDelete = carousels.findIndex(c => c.id === id);
        const nextCarousels = carousels.filter(c => c.id !== id);
        setCarousels(nextCarousels);
        
        if (activeCarouselId === id) {
            const nextActiveIndex = Math.max(0, indexToDelete - 1);
            const nextActiveId = nextCarousels[nextActiveIndex].id;
            setActiveCarouselId(nextActiveId);
            if (selectedCarouselId === id) {
                setSelectedCarouselId(null);
            }
        }
    }, [activeCarouselId, carousels, selectedCarouselId]);

    const getVideoForHalf = useCallback((layout: LayoutMode, half: SplitHalf): { file: File | null; ref: React.RefObject<HTMLVideoElement> } => {
        if (layout === 'topDuplicated' || layout === 'topOnly') {
            return { file: topVideoFile, ref: topVideoRef };
        }
        if (layout === 'bottomDuplicated' || layout === 'bottomOnly') {
            return { file: bottomVideoFile, ref: bottomVideoRef };
        }
        // split layout
        if (half === 'top') {
            return { file: topVideoFile, ref: topVideoRef };
        } else {
            return { file: bottomVideoFile, ref: bottomVideoRef };
        }
    }, [topVideoFile, bottomVideoFile]);

    const handleOpenSearch = useCallback((id: string, half: SplitHalf) => {
        setActiveSearchTarget({ id, half });
    }, []);

    const handleSelectFrameTimestamp = useCallback(async (idToUpdate: string, half: SplitHalf, timestamp: number) => {
        const img = generatedImages.find(i => i.id === idToUpdate);
        if (!img) return;

        const layout = img.layoutMode || 'split';
        const { file, ref } = getVideoForHalf(layout, half);
        if (!file || !ref.current) {
            setError('Para buscar outro frame, envie o vídeo correspondente primeiro.');
            return;
        }

        setError(null);
        try {
            const frame = await captureFrame(file, ref.current, timestamp);
            setGeneratedImages(prev => prev.map(item => {
                if (item.id === idToUpdate) {
                    if (half === 'top') {
                        const topFrame = frame;
                        return {
                            ...item,
                            topFrame: topFrame.dataUrl,
                            topTimestamp: topFrame.timestamp,
                            finalImage: '',
                        };
                    } else {
                        const bottomFrame = frame;
                        return {
                            ...item,
                            bottomFrame: bottomFrame.dataUrl,
                            bottomTimestamp: bottomFrame.timestamp,
                            finalImage: '',
                        };
                    }
                }
                return item;
            }));
        } catch (err: any) {
            setError(err.message || 'Falha ao atualizar o quadro com o frame selecionado.');
        }
    }, [generatedImages, getVideoForHalf, captureFrame, setGeneratedImages]);

    const handleLayoutChange = useCallback(async (idToUpdate: string, nextLayout: LayoutMode) => {
        if (regeneratingTarget) return;

        setError(null);
        setRegeneratingTarget({ id: idToUpdate, half: 'top' });

        try {
            const img = generatedImages.find(i => i.id === idToUpdate);
            if (!img) throw new Error('Imagem não encontrada.');

            let updatedTopFrame = img.topFrame;
            let updatedBottomFrame = img.bottomFrame;
            let updatedTopTimestamp = img.topTimestamp;
            let updatedBottomTimestamp = img.bottomTimestamp;

            if (nextLayout === 'split') {
                if (topVideoFile && topVideoRef.current) {
                    const topFrame = await captureFrame(topVideoFile, topVideoRef.current, img.topTimestamp);
                    updatedTopFrame = topFrame.dataUrl;
                    updatedTopTimestamp = topFrame.timestamp;
                }
                if (bottomVideoFile && bottomVideoRef.current) {
                    const bottomFrame = await captureFrame(bottomVideoFile, bottomVideoRef.current, img.bottomTimestamp);
                    updatedBottomFrame = bottomFrame.dataUrl;
                    updatedBottomTimestamp = bottomFrame.timestamp;
                }
            } else if (nextLayout === 'topOnly') {
                if (topVideoFile && topVideoRef.current) {
                    const topFrame = await captureFrame(topVideoFile, topVideoRef.current, img.topTimestamp);
                    updatedTopFrame = topFrame.dataUrl;
                    updatedTopTimestamp = topFrame.timestamp;
                }
            } else if (nextLayout === 'bottomOnly') {
                if (bottomVideoFile && bottomVideoRef.current) {
                    const bottomFrame = await captureFrame(bottomVideoFile, bottomVideoRef.current, img.bottomTimestamp);
                    updatedBottomFrame = bottomFrame.dataUrl;
                    updatedBottomTimestamp = bottomFrame.timestamp;
                }
            } else if (nextLayout === 'topDuplicated') {
                if (topVideoFile && topVideoRef.current) {
                    const topFrame = await captureFrame(topVideoFile, topVideoRef.current, img.topTimestamp);
                    const bottomFrame = await captureFrame(topVideoFile, topVideoRef.current, img.bottomTimestamp);
                    updatedTopFrame = topFrame.dataUrl;
                    updatedTopTimestamp = topFrame.timestamp;
                    updatedBottomFrame = bottomFrame.dataUrl;
                    updatedBottomTimestamp = bottomFrame.timestamp;
                }
            } else if (nextLayout === 'bottomDuplicated') {
                if (bottomVideoFile && bottomVideoRef.current) {
                    const topFrame = await captureFrame(bottomVideoFile, bottomVideoRef.current, img.topTimestamp);
                    const bottomFrame = await captureFrame(bottomVideoFile, bottomVideoRef.current, img.bottomTimestamp);
                    updatedTopFrame = topFrame.dataUrl;
                    updatedTopTimestamp = topFrame.timestamp;
                    updatedBottomFrame = bottomFrame.dataUrl;
                    updatedBottomTimestamp = bottomFrame.timestamp;
                }
            }

            setGeneratedImages(prev => prev.map(item => (item.id === idToUpdate ? {
                ...item,
                layoutMode: nextLayout,
                topFrame: updatedTopFrame,
                bottomFrame: updatedBottomFrame,
                topTimestamp: updatedTopTimestamp,
                bottomTimestamp: updatedBottomTimestamp,
                finalImage: '',
            } : item)));

        } catch (err: any) {
            setError(err.message || 'Falha ao alterar o layout.');
        } finally {
            setRegeneratingTarget(null);
        }
    }, [generatedImages, topVideoFile, bottomVideoFile, captureFrame, regeneratingTarget, setGeneratedImages]);

    const resetGeneratedImages = () => {
        setGeneratedImages([]);
        setSelectedCarouselId(null);
        setError(null);
    };

    const findNewTimestamp = (duration: number, existingTimestamps: number[]): number => {
        for (let i = 0; i < 20; i++) {
            const randomTime = Math.random() * duration;
            const minDistance = duration * 0.05;
            const isTooClose = existingTimestamps.some(ts => Math.abs(ts - randomTime) < minDistance);
            if (!isTooClose) return randomTime;
        }

        return Math.random() * duration;
    };

    const generateSplitFrame = useCallback(async (
        topTimestamp?: number,
        bottomTimestamp?: number,
        topCropPositionX = 50,
        bottomCropPositionX = 50,
    ): Promise<Omit<GeneratedImage, 'title'> | null> => {
        if (!topVideoFile && !bottomVideoFile) return null;
        if (topVideoFile && !topVideoRef.current) return null;
        if (bottomVideoFile && !bottomVideoRef.current) return null;

        let topFrameData = '';
        let topTime = 0;
        if (topVideoFile && topVideoRef.current) {
            const topFrame = await captureFrame(topVideoFile, topVideoRef.current, topTimestamp);
            topFrameData = topFrame.dataUrl;
            topTime = topFrame.timestamp;
        }

        let bottomFrameData = '';
        let bottomTime = 0;
        if (bottomVideoFile && bottomVideoRef.current) {
            const bottomFrame = await captureFrame(bottomVideoFile, bottomVideoRef.current, bottomTimestamp);
            bottomFrameData = bottomFrame.dataUrl;
            bottomTime = bottomFrame.timestamp;
        }

        // Determine default layout mode
        let defaultLayout: LayoutMode = 'split';
        if (!topVideoFile) {
            defaultLayout = 'bottomOnly';
        } else if (!bottomVideoFile) {
            defaultLayout = 'topOnly';
        }

        return {
            id: `${topTime}-${bottomTime}-${Math.random()}`,
            topFrame: topFrameData,
            bottomFrame: bottomFrameData,
            finalImage: '',
            text: '',
            highlightedWords: [],
            fontSize: 45,
            topCropPositionX,
            bottomCropPositionX,
            textPosition: 'bottom',
            topTimestamp: topTime,
            bottomTimestamp: bottomTime,
            layoutMode: defaultLayout,
        };
    }, [bottomVideoFile, captureFrame, topVideoFile]);

    const extractFrames = useCallback(async () => {
        if (!topVideoFile && !bottomVideoFile) return;

        setIsProcessing(true);
        setError(null);
        setGeneratedImages([]);

        try {
            const firstFrame = await generateSplitFrame();
            if (firstFrame) {
                setGeneratedImages([{ ...firstFrame, title: 'Print 01' }]);
                setSelectedCarouselId(activeCarouselId);
                setIsUploadExpanded(false);
            }
        } catch (err: any) {
            console.error('Error extracting split frame:', err);
            setError(err.message || 'Ocorreu um erro ao extrair os quadros.');
        } finally {
            setIsProcessing(false);
        }
    }, [activeCarouselId, bottomVideoFile, generateSplitFrame, setGeneratedImages, topVideoFile]);

    const handleCardUpdate = useCallback((
        id: string,
        fieldOrObj: keyof Omit<GeneratedImage, 'id'> | Partial<Omit<GeneratedImage, 'id'>>,
        value?: any
    ) => {
        setGeneratedImages(prevImages =>
            prevImages.map(img => {
                if (img.id === id) {
                    if (typeof fieldOrObj === 'object') {
                        return { ...img, ...fieldOrObj };
                    } else {
                        return { ...img, [fieldOrObj as string]: value };
                    }
                }
                return img;
            })
        );
    }, []);

    const handleAddCover = useCallback(async () => {
        if ((!topVideoFile && !bottomVideoFile) || isAddingCover) return;
        if (topVideoFile && !topVideoRef.current) return;
        if (bottomVideoFile && !bottomVideoRef.current) return;
        setIsAddingCover(true);
        setError(null);

        try {
            let topTimestamp: number | undefined;
            if (topVideoFile && topVideoRef.current) {
                const topProbe = await captureFrame(topVideoFile, topVideoRef.current, 0);
                topTimestamp = findNewTimestamp(topProbe.duration, generatedImages.map(img => img.topTimestamp));
            }

            let bottomTimestamp: number | undefined;
            if (bottomVideoFile && bottomVideoRef.current) {
                const bottomProbe = await captureFrame(bottomVideoFile, bottomVideoRef.current, 0);
                bottomTimestamp = findNewTimestamp(bottomProbe.duration, generatedImages.map(img => img.bottomTimestamp));
            }

            const lastImage = generatedImages[generatedImages.length - 1];

            const newFrame = await generateSplitFrame(
                topTimestamp,
                bottomTimestamp,
                lastImage?.topCropPositionX ?? 50,
                lastImage?.bottomCropPositionX ?? 50,
            );

            if (newFrame) {
                setGeneratedImages(prev => [...prev, {
                    ...newFrame,
                    title: `Print ${String(prev.length + 1).padStart(2, '0')}`,
                }]);
            }
        } catch (err: any) {
            setError(err.message || 'Falha ao gerar novo print.');
        } finally {
            setIsAddingCover(false);
        }
    }, [bottomVideoFile, captureFrame, generateSplitFrame, generatedImages, isAddingCover, topVideoFile]);

    const handleRegenerateHalf = useCallback(async (idToReplace: string, half: SplitHalf) => {
        if (regeneratingTarget) return;
        const originalImage = generatedImages.find(img => img.id === idToReplace);
        if (!originalImage) return;

        const layout = originalImage.layoutMode || 'split';
        const { file, ref } = getVideoForHalf(layout, half);
        if (!file || !ref.current) {
            setError('Para trocar esse print, envie o vídeo correspondente primeiro. O projeto JSON mantém a edição, mas não inclui os vídeos originais.');
            return;
        }

        setRegeneratingTarget({ id: idToReplace, half });
        setError(null);

        try {
            const probe = await captureFrame(file, ref.current, 0);
            const existingTimestamps = generatedImages
                .filter(img => img.id !== idToReplace)
                .map(img => half === 'top' ? img.topTimestamp : img.bottomTimestamp);

            const randomTimestamp = findNewTimestamp(probe.duration, existingTimestamps);
            const frame = await captureFrame(file, ref.current, randomTimestamp);

            setGeneratedImages(prev => prev.map(img => {
                if (img.id === idToReplace) {
                    if (half === 'top') {
                        const topFrame = frame;
                        return {
                            ...img,
                            topFrame: topFrame.dataUrl,
                            topTimestamp: topFrame.timestamp,
                            finalImage: '',
                        };
                    } else {
                        const bottomFrame = frame;
                        return {
                            ...img,
                            bottomFrame: bottomFrame.dataUrl,
                            bottomTimestamp: bottomFrame.timestamp,
                            finalImage: '',
                        };
                    }
                }
                return img;
            }));
        } catch (err: any) {
            setError(err.message || 'Falha ao regerar o quadro.');
        } finally {
            setRegeneratingTarget(null);
        }
    }, [generatedImages, getVideoForHalf, captureFrame, regeneratingTarget, setGeneratedImages]);

    const handleDeleteCover = useCallback((idToDelete: string) => {
        setGeneratedImages(prev => prev.filter(img => img.id !== idToDelete));
    }, []);

    const handleDownloadAll = async () => {
        if (generatedImages.length === 0 || isZipping) return;

        setIsZipping(true);
        setError(null);

        try {
            const zip = new JSZip();
            const project = createProjectPayload([activeCarousel], activeCarousel.id, activeCarousel.id);
            zip.file('projeto-carrossel-podcast.json', JSON.stringify(project, null, 2));

            for (let i = 0; i < generatedImages.length; i++) {
                const image = generatedImages[i];
                const response = await fetch(image.finalImage);
                const blob = await response.blob();
                const sanitizedTitle = sanitizeFileName(image.title, `print_${i + 1}`);
                zip.file(`${sanitizedTitle}.jpg`, blob);
            }

            const zipBlob = await zip.generateAsync({ type: 'blob' });
            const link = document.createElement('a');
            link.href = URL.createObjectURL(zipBlob);
            const zipName = `${sanitizeFileName(activeCarousel.name, 'carrossel')}.zip`;
            link.download = zipName;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            URL.revokeObjectURL(link.href);
        } catch (err) {
            console.error('Error zipping files:', err);
            setError('Não foi possível criar o arquivo zip. Por favor, tente baixar os arquivos individualmente.');
        } finally {
            setIsZipping(false);
        }
    };

    const handleDownloadAllCarousels = async () => {
        const hasImages = carousels.some(c => c.images.length > 0);
        if (!hasImages || isZipping) return;

        setIsZipping(true);
        setError(null);

        try {
            const zip = new JSZip();
            zip.file('projeto-todos-os-carrosseis.json', JSON.stringify(createProjectPayload(), null, 2));

            for (const carousel of carousels) {
                if (carousel.images.length === 0) continue;
                
                const folderName = sanitizeFileName(carousel.name, `carrossel_${carousel.id}`);
                const folder = zip.folder(folderName);
                if (!folder) continue;

                for (let i = 0; i < carousel.images.length; i++) {
                    const image = carousel.images[i];
                    const response = await fetch(image.finalImage);
                    const blob = await response.blob();
                    const sanitizedTitle = sanitizeFileName(image.title, `print_${i + 1}`);
                    folder.file(`${sanitizedTitle}.jpg`, blob);
                }
            }

            const zipBlob = await zip.generateAsync({ type: 'blob' });
            const link = document.createElement('a');
            link.href = URL.createObjectURL(zipBlob);
            link.download = 'todos-os-carrosseis.zip';
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            URL.revokeObjectURL(link.href);
        } catch (err) {
            console.error('Error zipping all carousels:', err);
            setError('Não foi possível criar o arquivo zip contendo todos os carrosséis.');
        } finally {
            setIsZipping(false);
        }
    };

    // Resolve search video file dynamically
    const searchTargetImg = activeSearchTarget ? generatedImages.find(img => img.id === activeSearchTarget.id) : null;
    const searchLayout = searchTargetImg?.layoutMode || 'split';
    const searchVideoInfo = activeSearchTarget ? getVideoForHalf(searchLayout, activeSearchTarget.half) : null;
    const searchVideoFile = searchVideoInfo?.file || null;
    const searchVideoLabel = searchVideoFile === topVideoFile ? 'Cima' : 'Baixo';

    const hasProjectImages = carousels.some(c => c.images.length > 0);
    const canGenerate = (!!topVideoFile || !!bottomVideoFile) && !isProcessing && !regeneratingTarget && !isAddingCover;
    const showCompact = ((topVideoFile && bottomVideoFile) || ((topVideoFile || bottomVideoFile) && generatedImages.length > 0)) && !isUploadExpanded;

    return (
        <div className="relative min-h-screen isolate overflow-hidden">
            <div className="absolute inset-0 -z-10 overflow-hidden">
                <div className="animate-aurora-1 absolute left-[50%] top-0 h-[48rem] w-[48rem] -translate-x-1/2 rounded-full bg-gradient-to-br from-[#0077b6] to-transparent opacity-20 blur-3xl"></div>
                <div className="animate-aurora-2 absolute left-[20%] top-[20%] h-[32rem] w-[50rem] -translate-x-1/2 rounded-full bg-gradient-to-br from-[#00adef] to-transparent opacity-10 blur-3xl"></div>
                <div className="animate-aurora-3 absolute right-[20%] bottom-[10%] h-[24rem] w-[40rem] translate-x-1/2 rounded-full bg-gradient-to-br from-purple-600 to-transparent opacity-10 blur-3xl"></div>
            </div>

            <header className="py-4 border-b border-white/10 flex justify-center">
                <img src="https://ik.imagekit.io/zslvvoal4/Logo%20Impact.webp?updatedAt=1761153002773" alt="Gerador de Carrosséis de Podcast Logo" className="w-auto h-10"/>
            </header>

            <div className="max-w-7xl mx-auto p-4 sm:p-6 lg:p-8">
                <main>
                    <div className="text-center my-8 sm:my-12">
                        <h1 className="text-4xl sm:text-5xl font-bold text-transparent bg-clip-text bg-gradient-to-r from-[#ffd84d] to-[#00adef]">
                            Gerador de Splits de Podcast
                        </h1>
                        <p className="mt-4 text-xl text-gray-400">
                            Envie uma ou duas câmeras, gere prints em split 50/50, tela cheia ou duplicado, e posicione a fala.
                        </p>
                    </div>
                
                    {showCompact ? (
                        /* Sleek, Premium Compact Header Banner */
                        <div className="max-w-2xl mx-auto bg-black/40 backdrop-blur-2xl rounded-2xl shadow-xl p-3 mb-8 border border-white/10 flex flex-wrap items-center justify-center gap-3">
                            <input
                                id="compact-top-file"
                                type="file"
                                accept="video/*"
                                className="hidden"
                                onChange={(e) => {
                                    const file = e.target.files?.[0];
                                    if (file) {
                                        setTopVideoFile(file);
                                        resetGeneratedImages();
                                    }
                                }}
                            />
                            <input
                                id="compact-bottom-file"
                                type="file"
                                accept="video/*"
                                className="hidden"
                                onChange={(e) => {
                                    const file = e.target.files?.[0];
                                    if (file) {
                                        setBottomVideoFile(file);
                                        resetGeneratedImages();
                                    }
                                }}
                            />
                            <input
                                id="compact-project-file"
                                type="file"
                                accept="application/json,.json"
                                className="hidden"
                                onChange={handleProjectUpload}
                            />
                            <div className="flex items-center gap-3 flex-wrap w-full justify-center">
                                <label
                                    htmlFor="compact-top-file"
                                    className="flex items-center gap-2 px-3.5 py-2 bg-white/5 hover:bg-white/10 hover:border-white/20 border border-white/10 rounded-xl text-xs text-gray-300 cursor-pointer transition duration-300 hover:scale-[1.02] active:scale-[0.98] select-none shadow-inner"
                                >
                                    <svg className="w-4 h-4 text-[#00adef]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
                                    </svg>
                                    <span>Câmera Cima: <strong className="text-white font-semibold">{topVideoFile ? topVideoFile.name : 'Nenhuma'}</strong></span>
                                    <span className="text-[10px] text-gray-400 bg-white/5 border border-white/5 px-2 py-0.5 rounded-md hover:bg-white/10 hover:text-white transition">Clique para trocar</span>
                                </label>
                                <label
                                    htmlFor="compact-bottom-file"
                                    className="flex items-center gap-2 px-3.5 py-2 bg-white/5 hover:bg-white/10 hover:border-white/20 border border-white/10 rounded-xl text-xs text-gray-300 cursor-pointer transition duration-300 hover:scale-[1.02] active:scale-[0.98] select-none shadow-inner"
                                >
                                    <svg className="w-4 h-4 text-purple-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
                                    </svg>
                                    <span>Câmera Baixo: <strong className="text-white font-semibold">{bottomVideoFile ? bottomVideoFile.name : 'Nenhuma'}</strong></span>
                                    <span className="text-[10px] text-gray-400 bg-white/5 border border-white/5 px-2 py-0.5 rounded-md hover:bg-white/10 hover:text-white transition">Clique para trocar</span>
                                </label>
                                <label
                                    htmlFor="compact-project-file"
                                    className="flex items-center gap-2 px-3.5 py-2 bg-[#ffd84d]/10 hover:bg-[#ffd84d]/15 hover:border-[#ffd84d]/30 border border-[#ffd84d]/20 rounded-xl text-xs text-[#ffd84d] cursor-pointer transition duration-300 hover:scale-[1.02] active:scale-[0.98] select-none shadow-inner"
                                >
                                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M12 16.5V9.75m0 0l-3 3m3-3l3 3M4.5 19.5h15A1.5 1.5 0 0021 18V6a1.5 1.5 0 00-1.5-1.5h-15A1.5 1.5 0 003 6v12a1.5 1.5 0 001.5 1.5z" />
                                    </svg>
                                    <span>Subir Projeto JSON</span>
                                </label>
                            </div>
                        </div>
                    ) : (
                        /* Expanded / Initial File Uploader block */
                        <div className="max-w-4xl mx-auto bg-black/30 backdrop-blur-xl rounded-2xl shadow-2xl p-6 mb-12 border border-white/10">
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                <FileUploader
                                    inputId="top-camera-file"
                                    label="Câmera de cima"
                                    onFileChange={(file) => {
                                        setTopVideoFile(file);
                                        resetGeneratedImages();
                                    }}
                                />
                                <FileUploader
                                    inputId="bottom-camera-file"
                                    label="Câmera de baixo"
                                    onFileChange={(file) => {
                                        setBottomVideoFile(file);
                                        resetGeneratedImages();
                                    }}
                                />
                            </div>
                            <div className="mt-6 flex items-center justify-between gap-4 text-sm text-gray-400">
                                <span>Texto padrão: tamanho 45, amarelo <span className="font-mono" style={{ color: DEFAULT_TEXT_COLOR }}>{DEFAULT_TEXT_COLOR}</span></span>
                            </div>
                            <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <label
                                    htmlFor="project-json-file"
                                    className="flex items-center justify-center gap-2 px-4 py-3 rounded-xl border border-[#ffd84d]/25 bg-[#ffd84d]/10 text-[#ffd84d] font-semibold text-sm cursor-pointer hover:bg-[#ffd84d]/15 transition"
                                >
                                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M12 16.5V9.75m0 0l-3 3m3-3l3 3M4.5 19.5h15A1.5 1.5 0 0021 18V6a1.5 1.5 0 00-1.5-1.5h-15A1.5 1.5 0 003 6v12a1.5 1.5 0 001.5 1.5z" />
                                    </svg>
                                    Subir Projeto JSON
                                </label>
                                <button
                                    type="button"
                                    onClick={() => handleDownloadProject('all')}
                                    disabled={!hasProjectImages}
                                    className="flex items-center justify-center gap-2 px-4 py-3 rounded-xl border border-white/10 bg-white/5 text-gray-200 font-semibold text-sm hover:bg-white/10 transition disabled:opacity-50 disabled:cursor-not-allowed"
                                >
                                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M16.5 12L12 16.5m0 0L7.5 12m4.5 4.5V3" />
                                    </svg>
                                    Baixar Projeto JSON
                                </button>
                                <input
                                    id="project-json-file"
                                    type="file"
                                    accept="application/json,.json"
                                    className="hidden"
                                    onChange={handleProjectUpload}
                                />
                            </div>
                            <Button 
                                onClick={extractFrames} 
                                disabled={!canGenerate}
                                className="w-full mt-6"
                            >
                                {isProcessing ? 'Gerando...' : 'Gerar Split'}
                            </Button>

                            {(topVideoFile || bottomVideoFile) && (
                                <div className="mt-4 flex justify-end">
                                    <button
                                        type="button"
                                        onClick={() => setIsUploadExpanded(false)}
                                        className="px-3.5 py-1.5 text-xs text-gray-400 hover:text-white transition duration-300 flex items-center gap-1"
                                    >
                                        <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                            <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 15.75l7.5-7.5 7.5 7.5" />
                                        </svg>
                                        Recolher
                                    </button>
                                </div>
                            )}
                        </div>
                    )}
                    
                    {error && (
                        <div className="text-center my-8 p-4 bg-red-500/20 text-red-400 border border-red-500/50 rounded-lg">
                            <p><strong>Erro:</strong> {error}</p>
                        </div>
                    )}

                    {isProcessing && <Loader />}

                    {(topVideoFile || bottomVideoFile || hasProjectImages) && (
                        <div className="mt-12">
                            {selectedCarouselId === null ? (
                                /* Visualizador em Grade dos Carrosséis */
                                <div className="max-w-4xl mx-auto">
                                    <div className="flex flex-wrap justify-between items-center gap-3 mb-6">
                                        <h2 className="text-2xl font-bold text-white">Seus Carrosséis</h2>
                                        <div className="flex flex-wrap gap-3">
                                            <button
                                                onClick={handleDownloadAllCarousels}
                                                disabled={isZipping || !carousels.some(c => c.images.length > 0)}
                                                className="px-4 py-2 bg-[#00adef]/20 hover:bg-[#00adef]/30 border border-[#00adef]/40 text-[#00adef] font-semibold rounded-xl transition duration-300 text-sm disabled:opacity-50 flex items-center gap-2 shadow-lg shadow-[#00adef]/5"
                                            >
                                                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                                    <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5m-13.5-9L12 3m0 0l4.5 4.5M12 3v13.5" />
                                                </svg>
                                                Baixar Todos (ZIP)
                                            </button>
                                            <button
                                                onClick={() => handleDownloadProject('all')}
                                                disabled={!hasProjectImages}
                                                className="px-4 py-2 bg-white/5 hover:bg-white/10 border border-white/10 text-gray-200 font-semibold rounded-xl transition duration-300 text-sm disabled:opacity-50 flex items-center gap-2"
                                            >
                                                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                                    <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5A3.375 3.375 0 0010.125 2.25H8.25m.75 12l3 3m0 0l3-3m-3 3v-6m-6.75 9h13.5A2.25 2.25 0 0021 18V9.75a2.25 2.25 0 00-.659-1.591l-5.25-5.25A2.25 2.25 0 0013.5 2.25H5.25A2.25 2.25 0 003 4.5V18a2.25 2.25 0 005.25 2.25z" />
                                                </svg>
                                                Baixar Projeto
                                            </button>
                                        </div>
                                    </div>
                                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-6">
                                        {carousels.map(carousel => (
                                            <div
                                                key={carousel.id}
                                                onClick={() => {
                                                    setActiveCarouselId(carousel.id);
                                                    setSelectedCarouselId(carousel.id);
                                                }}
                                                className="group cursor-pointer bg-black/30 backdrop-blur-xl border border-white/10 rounded-2xl p-6 hover:bg-black/45 hover:border-[#00adef]/50 hover:shadow-lg hover:shadow-[#00adef]/5 transition-all duration-300 flex flex-col justify-between aspect-[4/3]"
                                            >
                                                <div className="flex justify-between items-start">
                                                    <div className="p-3 bg-white/5 rounded-xl text-[#00adef] group-hover:bg-[#00adef]/15 transition duration-300">
                                                        <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                                            <path strokeLinecap="round" strokeLinejoin="round" d="M8 7v8a2 2 0 002 2h6M8 7V5a2 2 0 012-2h4.586a1 1 0 01.707.293l4.414 4.414a1 1 0 01.293.707V15a2 2 0 01-2 2h-2M8 7H6a2 2 0 00-2 2v10a2 2 0 002 2h8a2 2 0 002-2v-2" />
                                                        </svg>
                                                    </div>
                                                    <div className="flex gap-1.5" onClick={e => e.stopPropagation()}>
                                                        <button
                                                            onClick={() => {
                                                                const newName = prompt('Digite o novo nome para o carrossel:', carousel.name);
                                                                if (newName && newName.trim()) {
                                                                    handleRenameCarousel(carousel.id, newName.trim());
                                                                }
                                                            }}
                                                            className="p-1.5 text-gray-500 hover:text-[#00adef] hover:bg-white/5 rounded-lg transition"
                                                            title="Renomear Carrossel"
                                                        >
                                                            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                                                <path strokeLinecap="round" strokeLinejoin="round" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                                                            </svg>
                                                        </button>
                                                        {carousels.length > 1 && (
                                                            <button
                                                                onClick={() => {
                                                                    if (confirm(`Tem certeza que deseja excluir o carrossel "${carousel.name}"? Todos os prints dele serão apagados.`)) {
                                                                        handleDeleteCarousel(carousel.id);
                                                                    }
                                                                }}
                                                                className="p-1.5 text-gray-500 hover:text-red-400 hover:bg-white/5 rounded-lg transition"
                                                                title="Excluir Carrossel"
                                                            >
                                                                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                                                    <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                                                </svg>
                                                            </button>
                                                        )}
                                                    </div>
                                                </div>
                                                <div className="mt-4">
                                                    <h4 className="text-lg font-bold text-white group-hover:text-[#00adef] transition duration-300">
                                                        {carousel.name}
                                                    </h4>
                                                    <p className="text-sm text-gray-400 mt-1">
                                                        {carousel.images.length === 1 ? '1 print gerado' : `${carousel.images.length} prints gerados`}
                                                    </p>
                                                </div>
                                            </div>
                                        ))}

                                        {/* Card "Criar Novo Carrossel" - Estilizado como AddCoverCard */}
                                        <button
                                            onClick={handleAddCarousel}
                                            className="group bg-black/10 hover:bg-black/20 backdrop-blur-xl rounded-2xl border-2 border-dashed border-white/10 hover:border-[#00adef]/50 hover:shadow-lg hover:shadow-[#00adef]/5 transition-all duration-300 flex flex-col items-center justify-center aspect-[4/3] text-gray-400 hover:text-white"
                                        >
                                            <svg className="w-10 h-10 text-gray-500 group-hover:text-[#00adef] transition duration-300 mb-2" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                                                <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
                                            </svg>
                                            <span className="font-semibold text-sm">Criar Novo Carrossel</span>
                                        </button>
                                    </div>
                                </div>
                            ) : (
                                /* Detalhes do Carrossel Selecionado (Dissecado) */
                                <>
                                    <div className="flex flex-wrap justify-between items-center gap-4 mb-8">
                                        <div className="flex items-center gap-4">
                                            <button
                                                onClick={() => setSelectedCarouselId(null)}
                                                className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white/5 border border-white/10 text-white font-semibold hover:bg-white/10 transition duration-300 text-sm shadow-md"
                                            >
                                                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                                                    <path strokeLinecap="round" strokeLinejoin="round" d="M10.5 19.5L3 12m0 0l7.5-7.5M3 12h18" />
                                                </svg>
                                                Voltar para Carrosséis
                                            </button>
                                            <div>
                                                <h2 className="text-2xl font-bold text-white flex items-center gap-2">
                                                    {activeCarousel.name}
                                                    <button
                                                        onClick={() => {
                                                            const newName = prompt('Digite o novo nome para o carrossel:', activeCarousel.name);
                                                            if (newName && newName.trim()) {
                                                                handleRenameCarousel(activeCarousel.id, newName.trim());
                                                            }
                                                        }}
                                                        title="Renomear Carrossel"
                                                        className="text-gray-500 hover:text-[#00adef] transition duration-200"
                                                    >
                                                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                                            <path strokeLinecap="round" strokeLinejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L6.832 19.82a4.5 4.5 0 01-1.897 1.13l-2.685.8.8-2.685a4.5 4.5 0 011.13-1.897L16.863 4.487zm0 0L19.5 7.125" />
                                                        </svg>
                                                    </button>
                                                </h2>
                                                <p className="text-xs text-gray-400 mt-0.5">
                                                    {generatedImages.length === 1 ? '1 print' : `${generatedImages.length} prints`} neste carrossel
                                                </p>
                                            </div>
                                        </div>
                                        <div className="flex flex-wrap gap-3">
                                            <button
                                                type="button"
                                                onClick={() => handleDownloadProject('active')}
                                                disabled={generatedImages.length === 0}
                                                className="px-4 py-2.5 font-semibold text-gray-200 rounded-lg border border-white/10 bg-white/5 hover:bg-white/10 transition disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 text-sm shadow-md"
                                            >
                                                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                                    <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5A3.375 3.375 0 0010.125 2.25H8.25m.75 12l3 3m0 0l3-3m-3 3v-6m-6.75 9h13.5A2.25 2.25 0 0021 18V9.75a2.25 2.25 0 00-.659-1.591l-5.25-5.25A2.25 2.25 0 0013.5 2.25H5.25A2.25 2.25 0 003 4.5V18a2.25 2.25 0 005.25 2.25z" />
                                                </svg>
                                                Baixar Projeto JSON
                                            </button>
                                            <button 
                                                onClick={handleDownloadAll} 
                                                disabled={isZipping || isProcessing || !!regeneratingTarget || isAddingCover || generatedImages.length === 0}
                                                className="px-4 py-2.5 font-semibold text-white rounded-lg border border-[#00adef]/30 bg-[#00adef]/10 hover:bg-[#00adef]/20 transition disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 text-sm shadow-md"
                                            >
                                                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                                    <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M16.5 12L12 16.5m0 0L7.5 12m4.5 4.5V3" />
                                                </svg>
                                                {isZipping ? 'Processando...' : 'Baixar Carrossel Atual'}
                                            </button>
                                        </div>
                                    </div>
                                    
                                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
                                        {generatedImages.map((image) => (
                                            <ImageCard 
                                                key={image.id} 
                                                image={image} 
                                                onUpdate={handleCardUpdate}
                                                onRegenerateHalf={handleRegenerateHalf}
                                                regeneratingHalf={regeneratingTarget?.id === image.id ? regeneratingTarget.half : null}
                                                onDelete={handleDeleteCover}
                                                onOpenSearch={handleOpenSearch}
                                                onLayoutChange={handleLayoutChange}
                                            />
                                        ))}
                                        <AddCoverCard 
                                            onClick={handleAddCover}
                                            isLoading={isAddingCover}
                                            isDisabled={isZipping || isProcessing || !!regeneratingTarget}
                                        />
                                    </div>
                                </>
                            )}
                        </div>
                    )}
                </main>
            </div>
            <video ref={topVideoRef} className="hidden" muted playsInline crossOrigin="anonymous" />
            <video ref={bottomVideoRef} className="hidden" muted playsInline crossOrigin="anonymous" />
            <canvas ref={canvasRef} className="hidden" />

            {activeSearchTarget && (
                <QuickFrameSearchModal
                    isOpen={!!activeSearchTarget}
                    onClose={() => setActiveSearchTarget(null)}
                    videoFile={searchVideoFile}
                    currentTimestamp={
                        searchTargetImg?.[
                            activeSearchTarget.half === 'top' ? 'topTimestamp' : 'bottomTimestamp'
                        ] || 0
                    }
                    onSelectTimestamp={(ts) => handleSelectFrameTimestamp(activeSearchTarget.id, activeSearchTarget.half, ts)}
                    title={`Busca Rápida de Expressão - Câmera de ${searchVideoLabel}`}
                />
            )}
        </div>
    );
};

export default App;
