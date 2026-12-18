import { clsx, type ClassValue } from "clsx"
import { extendTailwindMerge } from "tailwind-merge"

// NOVARA's custom type-scale voices (text-micro / text-caption / text-body /
// text-lead / text-title — see globals.css @theme) are FONT-SIZE utilities.
// tailwind-merge can't know that from the name alone: unclassified `text-*`
// values fall into the text-color group, so `cn("text-body", "text-background")`
// would silently drop `text-body` as a conflicting color. Registering them in
// the font-size group makes merging behave exactly like Tailwind's built-ins:
// same-group later-wins, cross-group coexists.
const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      "font-size": [{ text: ["micro", "caption", "body", "lead", "title"] }],
    },
  },
})

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}
