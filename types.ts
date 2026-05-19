export interface GeneratedImage {
  id: string;
  topFrame: string;
  bottomFrame: string;
  finalImage: string;
  text: string;
  highlightedWords: string[];
  fontSize: number;
  topCropPositionX: number;
  bottomCropPositionX: number;
  textPosition: 'top' | 'bottom';
  topTimestamp: number;
  bottomTimestamp: number;
  title: string;
}

export interface Carousel {
  id: string;
  name: string;
  images: GeneratedImage[];
}
