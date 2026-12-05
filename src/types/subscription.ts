export type UserPlan = 'free' | 'pro';

export type QuotaFeatureKey =
  | 'ia'
  | 'saved'
  | 'mp4'
  | 'pdf'
  | 'png'
  | 'ppt'
  | 'playerSheetDownload';

export interface UsageCounters {
  iaCount: number;
  savedCount: number;
  mp4Count: number;
  pdfCount: number;
  pngCount: number;
  pptCount: number;
  playerSheetDownloadCount: number;
}

export interface UserAccountDoc {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string;
  plan: UserPlan;
  usage: UsageCounters;
}

export const DEFAULT_USAGE_COUNTERS: UsageCounters = {
  iaCount: 0,
  savedCount: 0,
  mp4Count: 0,
  pdfCount: 0,
  pngCount: 0,
  pptCount: 0,
  playerSheetDownloadCount: 0,
};

export const FREE_PLAN_LIMITS: Readonly<Record<QuotaFeatureKey, number>> = {
  ia: 6,
  saved: 1,
  mp4: 1,
  pdf: 1,
  png: 1,
  ppt: 1,
  playerSheetDownload: 1,
};

export const FEATURE_USAGE_FIELD: Readonly<Record<QuotaFeatureKey, keyof UsageCounters>> = {
  ia: 'iaCount',
  saved: 'savedCount',
  mp4: 'mp4Count',
  pdf: 'pdfCount',
  png: 'pngCount',
  ppt: 'pptCount',
  playerSheetDownload: 'playerSheetDownloadCount',
};

export const FEATURE_METADATA: Readonly<
  Record<QuotaFeatureKey, { label: string; limitDescription: string }>
> = {
  ia: {
    label: 'Asistente IA y Voz',
    limitDescription:
      'Alcanzaste el límite de 6 ejercicios con IA y síntesis por voz incluidos en el Plan Gratis.',
  },
  saved: {
    label: 'Biblioteca de Ejercicios',
    limitDescription: 'El Plan Gratis incluye hasta 1 ejercicio guardado por cuenta.',
  },
  mp4: {
    label: 'Exportación de Video (MP4/WebM)',
    limitDescription: 'El Plan Gratis incluye 1 descarga gratuita de video animado.',
  },
  pdf: {
    label: 'Exportación de Ficha PDF',
    limitDescription: 'El Plan Gratis incluye 1 descarga gratuita de ficha metodológica en PDF.',
  },
  png: {
    label: 'Exportación de Imagen PNG',
    limitDescription: 'El Plan Gratis incluye 1 descarga gratuita de imagen PNG en alta resolución.',
  },
  ppt: {
    label: 'Exportación a PowerPoint / Slides',
    limitDescription: 'El Plan Gratis incluye 1 exportación gratuita a presentación (.pptx).',
  },
  playerSheetDownload: {
    label: 'Ficha Individual de Jugador y PF',
    limitDescription:
      'Puedes cargar datos y fotos libremente; el Plan Gratis incluye 1 descarga de prueba de ficha individual PDF.',
  },
};
