// Vendored from olai-frontend/lib/utils.js by scripts/sync-card-render.sh — do not edit here.
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs) {
  return twMerge(clsx(inputs));
}