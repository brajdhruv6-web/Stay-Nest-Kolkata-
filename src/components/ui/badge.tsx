import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

const badgeVariants = cva(
  "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2",
  {
    variants: {
      variant: {
        default:
          "border-transparent bg-primary text-primary-foreground hover:bg-primary/80",
        secondary:
          "border-transparent bg-secondary text-secondary-foreground hover:bg-secondary/80",
        destructive:
          "border-transparent bg-destructive text-destructive-foreground hover:bg-destructive/80",
        outline: "text-foreground",
        daily:
          "border-sky-300/60 bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900 text-slate-100 shadow-md shadow-sky-500/20",
        monthly:
          "border-fuchsia-300/60 bg-gradient-to-r from-indigo-950 via-purple-800 to-fuchsia-900 text-fuchsia-50 shadow-md shadow-purple-500/30",
        yearly:
          "border-amber-200 bg-gradient-to-r from-amber-400 via-yellow-200 to-amber-500 text-amber-950 font-bold shadow-md shadow-amber-500/40 premium-shine-surface",
        booknow:
          "border-emerald-300/60 bg-gradient-to-r from-emerald-950 via-emerald-800 to-teal-900 text-emerald-50 shadow-md shadow-emerald-500/25",
        vip: "border-transparent bg-gradient-to-r from-premium-gradient-start to-premium-gradient-end text-primary-foreground shadow-lg bg-[length:200%_auto] animate-gradient-shift",
        sponsored: "border-transparent bg-gradient-to-r from-sponsored-gradient-start to-sponsored-gradient-end text-orange-950 shadow-lg shadow-amber-500/30 animate-float",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <div className={cn(badgeVariants({ variant }), className)} {...props} />
  )
}

export { Badge, badgeVariants }
