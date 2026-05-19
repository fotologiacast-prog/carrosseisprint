import React, { useState, useEffect, useRef } from 'react';

interface QuickFrameSearchModalProps {
    isOpen: boolean;
    onClose: () => void;
    videoFile: File | null;
    currentTimestamp: number;
    onSelectTimestamp: (timestamp: number) => void;
    title: string;
}

type RangeOption = '30s' | '2m' | '10m' | 'full';

const formatTime = (seconds: number) => {
    if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
    const hrs = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    const secs = Math.floor(seconds % 60);
    
    const pad = (n: number) => String(n).padStart(2, '0');
    if (hrs > 0) {
        return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
    }
    return `${pad(mins)}:${pad(secs)}`;
};

export const QuickFrameSearchModal: React.FC<QuickFrameSearchModalProps> = ({
    isOpen,
    onClose,
    videoFile,
    currentTimestamp,
    onSelectTimestamp,
    title,
}) => {
    const [videoDuration, setVideoDuration] = useState<number>(0);
    const [baseTime, setBaseTime] = useState<number>(currentTimestamp);
    const [sliderTime, setSliderTime] = useState<number>(currentTimestamp);
    const [range, setRange] = useState<RangeOption>('2m');
    const [frames, setFrames] = useState<{ timestamp: number; dataUrl: string | null }[]>([]);
    const [isLoadingMetadata, setIsLoadingMetadata] = useState<boolean>(true);
    const extractionIdRef = useRef<number>(0);

    // Load video metadata once to get duration
    useEffect(() => {
        if (!isOpen || !videoFile) return;

        setIsLoadingMetadata(true);
        const video = document.createElement('video');
        video.muted = true;
        video.playsInline = true;
        const objectUrl = URL.createObjectURL(videoFile);
        video.src = objectUrl;

        const onLoadedMetadata = () => {
            setVideoDuration(video.duration);
            setIsLoadingMetadata(false);
            // Set baseTime and sliderTime clamped to video duration
            const clamped = Math.min(Math.max(0, currentTimestamp), video.duration);
            setBaseTime(clamped);
            setSliderTime(clamped);
            video.removeAttribute('src');
            video.load();
            URL.revokeObjectURL(objectUrl);
        };

        const onError = () => {
            setIsLoadingMetadata(false);
            video.removeAttribute('src');
            video.load();
            URL.revokeObjectURL(objectUrl);
        };

        video.addEventListener('loadedmetadata', onLoadedMetadata);
        video.addEventListener('error', onError);

        return () => {
            video.removeEventListener('loadedmetadata', onLoadedMetadata);
            video.removeEventListener('error', onError);
        };
    }, [isOpen, videoFile, currentTimestamp]);

    // Generate grid timestamps
    const getTimestamps = (): number[] => {
        if (videoDuration === 0) return [];
        const count = 24;
        const result: number[] = [];

        if (range === 'full') {
            const step = videoDuration / (count + 1);
            for (let i = 1; i <= count; i++) {
                result.push(i * step);
            }
        } else {
            let radius = 15; // default 30s range
            if (range === '2m') radius = 60;
            if (range === '10m') radius = 300;

            const start = Math.max(0, baseTime - radius);
            const end = Math.min(videoDuration, baseTime + radius);
            const actualRange = end - start;
            
            if (actualRange <= 0) return [];
            
            const step = actualRange / (count - 1);
            for (let i = 0; i < count; i++) {
                result.push(start + i * step);
            }
        }
        return result;
    };

    // Extract frames when timestamps, baseTime, or range changes
    useEffect(() => {
        if (!isOpen || !videoFile || videoDuration === 0) return;

        const targetTimestamps = getTimestamps();
        if (targetTimestamps.length === 0) return;

        // Initialize frames state with placeholders
        setFrames(targetTimestamps.map(ts => ({ timestamp: ts, dataUrl: null })));

        // Increment extraction generation to cancel previous running loops
        const currentExtractionId = ++extractionIdRef.current;
        const abortController = new AbortController();

        const extract = async () => {
            const video = document.createElement('video');
            video.muted = true;
            video.playsInline = true;
            video.preload = 'auto';

            const objectUrl = URL.createObjectURL(videoFile);
            video.src = objectUrl;

            const cleanup = () => {
                video.removeAttribute('src');
                video.load();
                URL.revokeObjectURL(objectUrl);
            };

            try {
                // Wait for metadata again on this new element
                await new Promise<void>((resolve, reject) => {
                    if (abortController.signal.aborted) {
                        reject(new Error('Aborted'));
                        return;
                    }
                    const onLoaded = () => {
                        video.removeEventListener('loadedmetadata', onLoaded);
                        video.removeEventListener('error', onError);
                        resolve();
                    };
                    const onError = () => {
                        video.removeEventListener('loadedmetadata', onLoaded);
                        video.removeEventListener('error', onError);
                        reject(new Error('Metadata error'));
                    };
                    video.addEventListener('loadedmetadata', onLoaded);
                    video.addEventListener('error', onError);
                });

                const canvas = document.createElement('canvas');
                canvas.width = 320; // Lower resolution for faster search thumbnails
                canvas.height = 180;
                const ctx = canvas.getContext('2d');
                if (!ctx) throw new Error('No canvas context');

                for (let i = 0; i < targetTimestamps.length; i++) {
                    if (abortController.signal.aborted || currentExtractionId !== extractionIdRef.current) {
                        break;
                    }

                    const ts = targetTimestamps[i];
                    const clampedTs = Math.min(Math.max(0, ts), videoDuration - 0.05);

                    try {
                        const dataUrl = await new Promise<string>((resolve, reject) => {
                            const onSeeked = () => {
                                video.removeEventListener('seeked', onSeeked);
                                video.removeEventListener('error', onSeekError);
                                try {
                                    ctx.filter = 'contrast(1.035) brightness(1.01)';
                                    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
                                    ctx.filter = 'none';
                                    resolve(canvas.toDataURL('image/jpeg', 0.5));
                                } catch (err) {
                                    reject(err);
                                }
                            };
                            const onSeekError = () => {
                                video.removeEventListener('seeked', onSeeked);
                                video.removeEventListener('error', onSeekError);
                                reject(new Error('Seek error'));
                            };
                            video.addEventListener('seeked', onSeeked);
                            video.addEventListener('error', onSeekError);
                            video.currentTime = clampedTs;
                        });

                        if (abortController.signal.aborted || currentExtractionId !== extractionIdRef.current) {
                            break;
                        }

                        // Update single frame
                        setFrames(prev => prev.map((f, idx) => idx === i ? { ...f, dataUrl } : f));
                    } catch (err) {
                        console.error('Error seeking frame:', err);
                    }
                }
            } catch (err) {
                console.error('Error preparing video for frame extraction:', err);
            } finally {
                cleanup();
            }
        };

        extract();

        return () => {
            abortController.abort();
        };
    }, [isOpen, videoFile, videoDuration, baseTime, range]);

    if (!isOpen) return null;

    const handleSliderChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        setSliderTime(parseFloat(e.target.value));
    };

    const handleSliderRelease = () => {
        setBaseTime(sliderTime);
    };

    return (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-md flex items-center justify-center p-4">
            <div className="bg-slate-900/90 border border-white/10 rounded-2xl max-w-5xl w-full max-h-[90vh] flex flex-col shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200">
                
                {/* Header */}
                <div className="p-6 border-b border-white/10 flex justify-between items-start">
                    <div>
                        <h3 className="text-xl font-bold text-white">{title}</h3>
                        <p className="text-sm text-gray-400 mt-1">
                            {!videoFile 
                                ? 'Nenhum vídeo enviado.' 
                                : `Vídeo: ${videoFile.name} (${formatTime(videoDuration)})`
                            }
                        </p>
                    </div>
                    <button 
                        onClick={onClose}
                        className="text-gray-400 hover:text-white bg-white/5 hover:bg-white/10 p-2 rounded-lg transition"
                    >
                        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                        </svg>
                    </button>
                </div>

                {!videoFile ? (
                    <div className="p-12 text-center text-gray-400">
                        Por favor, envie o vídeo correspondente primeiro para poder usar a busca rápida.
                    </div>
                ) : isLoadingMetadata ? (
                    <div className="p-12 flex flex-col items-center justify-center text-gray-400 space-y-4">
                        <div className="animate-spin rounded-full h-10 w-10 border-t-2 border-b-2 border-[#00adef]"></div>
                        <p>Carregando informações do vídeo...</p>
                    </div>
                ) : (
                    <>
                        {/* Controls Panel */}
                        <div className="p-6 bg-slate-950/40 border-b border-white/5 space-y-6">
                            {/* Time Slider */}
                            {range !== 'full' && (
                                <div className="space-y-2">
                                    <div className="flex justify-between items-center text-sm">
                                        <span className="text-gray-300 font-semibold">Tempo Central da Busca</span>
                                        <span className="font-mono bg-white/10 px-2 py-0.5 rounded text-white text-base">
                                            {formatTime(sliderTime)}
                                        </span>
                                    </div>
                                    <input 
                                        type="range"
                                        min={0}
                                        max={videoDuration}
                                        step={0.1}
                                        value={sliderTime}
                                        onChange={handleSliderChange}
                                        onMouseUp={handleSliderRelease}
                                        onTouchEnd={handleSliderRelease}
                                        className="w-full h-2 bg-white/10 rounded-lg appearance-none cursor-pointer accent-[#00adef]"
                                    />
                                    <div className="flex justify-between text-xs text-gray-500 font-mono">
                                        <span>00:00</span>
                                        <span>{formatTime(videoDuration)}</span>
                                    </div>
                                </div>
                            )}

                            {/* Range Selector */}
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                                <span className="text-sm text-gray-300 font-semibold">Intervalo de Busca</span>
                                <div className="flex bg-slate-900 border border-white/10 p-1 rounded-lg">
                                    {(['30s', '2m', '10m', 'full'] as const).map((opt) => {
                                        const label = opt === '30s' ? '±15s (Fino)' 
                                                    : opt === '2m' ? '±1m (Médio)' 
                                                    : opt === '10m' ? '±5m (Largo)' 
                                                    : 'Vídeo Inteiro';
                                        return (
                                            <button
                                                key={opt}
                                                onClick={() => setRange(opt)}
                                                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition ${range === opt ? 'bg-[#00adef] text-white' : 'text-gray-400 hover:text-white'}`}
                                            >
                                                {label}
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                        </div>

                        {/* Grid */}
                        <div className="flex-grow overflow-y-auto p-6 bg-slate-950/20">
                            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
                                {frames.map((frame, index) => (
                                    <div 
                                        key={index}
                                        onClick={() => {
                                            if (frame.dataUrl) {
                                                onSelectTimestamp(frame.timestamp);
                                                onClose();
                                            }
                                        }}
                                        className={`group relative aspect-[16/9] bg-slate-900 rounded-lg border border-white/5 overflow-hidden transition-all duration-300 ${frame.dataUrl ? 'cursor-pointer hover:border-[#00adef] hover:scale-[1.03] hover:shadow-lg hover:shadow-[#00adef]/20' : 'cursor-wait'}`}
                                    >
                                        {frame.dataUrl ? (
                                            <>
                                                <img 
                                                    src={frame.dataUrl} 
                                                    alt={`Frame ${formatTime(frame.timestamp)}`}
                                                    className="w-full h-full object-cover"
                                                />
                                                <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                                                    <span className="bg-[#00adef] text-white text-xs font-bold px-2 py-1 rounded shadow-lg">
                                                        Selecionar
                                                    </span>
                                                </div>
                                                <span className="absolute bottom-1.5 right-1.5 bg-black/75 px-1.5 py-0.5 rounded text-[10px] font-mono text-gray-200">
                                                    {formatTime(frame.timestamp)}
                                                </span>
                                            </>
                                        ) : (
                                            <div className="w-full h-full flex items-center justify-center bg-slate-900">
                                                <div className="animate-pulse flex flex-col items-center space-y-1">
                                                    <div className="w-6 h-6 rounded-full border-2 border-t-transparent border-white/20 animate-spin"></div>
                                                    <span className="text-[10px] text-gray-500 font-mono">{formatTime(frame.timestamp)}</span>
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                ))}
                            </div>
                        </div>
                    </>
                )}
                
                {/* Footer */}
                <div className="p-4 border-t border-white/10 bg-slate-950/40 flex justify-end">
                    <button 
                        onClick={onClose}
                        className="bg-white/10 hover:bg-white/20 text-white font-semibold px-4 py-2 rounded-lg transition text-sm"
                    >
                        Fechar
                    </button>
                </div>

            </div>
        </div>
    );
};
