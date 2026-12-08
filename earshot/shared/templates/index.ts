import { legal } from './legal.js';
import { builders, creative, education, faith, media, medical, personal, research } from './more.js';
import { CATEGORIES, type Template } from './schema.js';
import { business, everyday, meetings, people, sales } from './work.js';

export * from './schema.js';

/** The built-in library, in category order. */
export const TEMPLATES: Template[] = [
  ...everyday,
  ...legal,
  ...meetings,
  ...sales,
  ...people,
  ...business,
  ...medical,
  ...education,
  ...research,
  ...media,
  ...builders,
  ...creative,
  ...faith,
  ...personal,
];

export const DEFAULT_TEMPLATE = 'summary';

export const builtinTemplate = (id: string): Template | undefined => TEMPLATES.find((t) => t.id === id);

export function categoryOf(t: Template) {
  return CATEGORIES.find((c) => c.id === t.category) ?? CATEGORIES[0];
}
