// Asset helpers shared by client and server.

export const ASSET_CATEGORIES = [
  'Laptop',
  'Desktop',
  'Phone',
  'SIM',
  'Tablet',
  'ID card',
  'Vehicle',
  'Furniture',
  'Accessory',
  'Other',
];

const PREFIX: Record<string, string> = {
  Laptop: 'LAP',
  Desktop: 'DSK',
  Phone: 'PHN',
  SIM: 'SIM',
  Tablet: 'TAB',
  'ID card': 'IDC',
  Vehicle: 'VEH',
  Furniture: 'FUR',
  Accessory: 'ACC',
};

export function assetTagPrefix(category: string): string {
  return PREFIX[category] ?? 'AST';
}

export const CONDITION_LABEL = {
  NEW: 'New',
  GOOD: 'Good',
  FAIR: 'Fair (wear and tear)',
  DAMAGED: 'Damaged',
  LOST: 'Lost',
} as const;

export const ASSET_STATUS_LABEL = {
  IN_STOCK: 'In stock',
  ASSIGNED: 'Assigned',
  IN_REPAIR: 'In repair',
  RETIRED: 'Retired',
} as const;

export const REQUEST_KIND_LABEL = {
  NEW: 'New asset',
  REPLACEMENT: 'Replacement',
  REPAIR: 'Repair',
  ID_CARD: 'ID card',
} as const;
