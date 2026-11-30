import { useRef } from "react";
import { CardColors } from "./types";
import { COLOR_PALETTES, ColorPalette } from "./color-palettes";

interface ColorCustomizationTabProps {
  selectedColors: CardColors;
  onColorsChange: (colors: CardColors) => void;
}

export default function ColorCustomizationTab({
  selectedColors,
  onColorsChange,
}: ColorCustomizationTabProps) {
  const backgroundColorRef = useRef<HTMLInputElement>(null);
  const primaryColorRef = useRef<HTMLInputElement>(null);
  const secondaryColorRef = useRef<HTMLInputElement>(null);
  const tertiaryColorRef = useRef<HTMLInputElement>(null);
  const isPaletteSelected = (palette: ColorPalette) => {
    return (
      palette.background === selectedColors.background &&
      palette.primary === selectedColors.primary &&
      palette.secondary === selectedColors.secondary &&
      palette.tertiary === selectedColors.tertiary
    );
  };

  const handlePaletteSelect = (palette: ColorPalette, e: React.MouseEvent) => {
    // Only select palette if clicking on the palette card, not on color strips
    const target = e.target as HTMLElement;
    if (target.closest('.color-strip') || target.closest('.color-segment')) {
      return; // Don't select palette if clicking on a color
    }
    onColorsChange({
      background: palette.background,
      primary: palette.primary,
      secondary: palette.secondary,
      tertiary: palette.tertiary,
    });
  };

  const handleColorChange = (colorType: keyof CardColors, value: string) => {
    onColorsChange({
      ...selectedColors,
      [colorType]: value,
    });
  };

  const openColorPicker = (colorType: keyof CardColors) => {
    let ref: HTMLInputElement | null = null;
    if (colorType === "background") ref = backgroundColorRef.current;
    else if (colorType === "primary") ref = primaryColorRef.current;
    else if (colorType === "secondary") ref = secondaryColorRef.current;
    else if (colorType === "tertiary") ref = tertiaryColorRef.current;
    
    if (ref) {
      ref.value = selectedColors[colorType];
      ref.click();
    }
  };

  return (
    <div className="flex flex-col gap-6 p-8">
      <div className="mb-2">
        <h2 className="text-2xl font-semibold text-gray-900">
          Customize Your Card
        </h2>
      </div>
      <div>
        {/* Hidden color pickers */}
        <input
          ref={backgroundColorRef}
          type="color"
          value={selectedColors.background}
          onChange={(e) => handleColorChange("background", e.target.value)}
          className="hidden"
        />
        <input
          ref={primaryColorRef}
          type="color"
          value={selectedColors.primary}
          onChange={(e) => handleColorChange("primary", e.target.value)}
          className="hidden"
        />
        <input
          ref={secondaryColorRef}
          type="color"
          value={selectedColors.secondary}
          onChange={(e) => handleColorChange("secondary", e.target.value)}
          className="hidden"
        />
        <input
          ref={tertiaryColorRef}
          type="color"
          value={selectedColors.tertiary}
          onChange={(e) => handleColorChange("tertiary", e.target.value)}
          className="hidden"
        />

        {/* Color Palettes Section */}
        <div>
          <h3 className="mb-3 text-sm font-semibold text-gray-700">
            Color Palettes
          </h3>
          <div className="grid grid-cols-1 gap-3">
            {COLOR_PALETTES.map((palette) => {
              const isSelected = isPaletteSelected(palette);
              
              return (
                <div
                  key={palette.id}
                  onClick={(e) => handlePaletteSelect(palette, e)}
                  className={`w-full cursor-pointer rounded-lg bg-white p-4 transition-all ${
                    isSelected
                      ? "border-2 border-primary shadow-sm"
                      : "border border-gray-200 hover:border-primary/40"
                  }`}
                >
                  {/* Palette Label */}
                  <div className="mb-3">
                    <span className="text-sm font-medium text-gray-900">
                      {palette.name}
                    </span>
                  </div>
                  
                  {/* Horizontal Color Strip */}
                  <div className="color-strip flex h-12 w-full overflow-hidden rounded-lg cursor-pointer">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openColorPicker("background");
                      }}
                      className="color-segment flex-1 cursor-pointer hover:opacity-80 transition-opacity"
                      style={{ backgroundColor: palette.background }}
                      title="Click to change Background Color"
                    />
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openColorPicker("primary");
                      }}
                      className="color-segment flex-1 cursor-pointer hover:opacity-80 transition-opacity"
                      style={{ backgroundColor: palette.primary }}
                      title="Click to change Primary Color"
                    />
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openColorPicker("secondary");
                      }}
                      className="color-segment flex-1 cursor-pointer hover:opacity-80 transition-opacity"
                      style={{ backgroundColor: palette.secondary }}
                      title="Click to change Secondary Color"
                    />
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openColorPicker("tertiary");
                      }}
                      className="color-segment flex-1 cursor-pointer hover:opacity-80 transition-opacity"
                      style={{ backgroundColor: palette.tertiary }}
                      title="Click to change Tertiary Color"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
