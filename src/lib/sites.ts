export const SITE_KIND_LABEL = {
  HEAD_OFFICE: 'Head office',
  BRANCH: 'Branch',
  PLANT: 'Plant',
  CLIENT: 'Client site',
} as const;
export type SiteKindCode = keyof typeof SITE_KIND_LABEL;
