export type LayoutMode = 'split' | 'topOnly' | 'bottomOnly' | 'topDuplicated' | 'bottomDuplicated';

export interface GeneratedImage {
  id: string;
  topFrame: string;
  bottomFrame: string;
  finalImage: string;
  text: string;
  bottomText?: string;
  highlightedWords: string[];
  fontSize: number;
  topCropPositionX: number;
  bottomCropPositionX: number;
  textPosition: 'top' | 'bottom' | 'both';
  topTimestamp: number;
  bottomTimestamp: number;
  title: string;
  layoutMode?: LayoutMode;
}

export interface Carousel {
  id: string;
  name: string;
  images: GeneratedImage[];
}

export interface CarouselProject {
  projectType: 'podcast-carousel-project';
  version: number;
  exportedAt: string;
  activeCarouselId: string;
  selectedCarouselId: string | null;
  carousels: Carousel[];
}
