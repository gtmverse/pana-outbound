import * as React from "react";

import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export interface NumberInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "type"> {}

const NumberInput = React.forwardRef<HTMLInputElement, NumberInputProps>(
  ({ className, min = 0, ...props }, ref) => {
    return (
      <Input
        ref={ref}
        type="number"
        min={min}
        inputMode="decimal"
        className={cn(
          "h-9 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none",
          className,
        )}
        {...props}
      />
    );
  },
);

NumberInput.displayName = "NumberInput";

export { NumberInput };
