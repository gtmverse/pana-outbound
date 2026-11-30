import React, { useState, useEffect, useRef } from "react";
import { Input } from "@/components/ui/input";
import { MapPin, Loader2, Search } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

interface Prediction {
  place_id: string;
  description: string;
}

interface PlaceDetails {
  name: string;
  formatted_address: string;
  address_components: any[];
  geometry: {
    location: {
      lat: number;
      lng: number;
    };
  };
  url: string;
}

interface PlacesAutocompleteInputProps {
  value: string;
  onChange: (value: string) => void;
  onPlaceSelect: (place: PlaceDetails) => void;
  placeholder?: string;
  className?: string;
  id?: string;
  name?: string;
  required?: boolean;
  /** ISO 3166-1 alpha-2 (e.g. "us", "in"). Omit for worldwide autocomplete. */
  regionCode?: string;
}

export function PlacesAutocompleteInput({
  value,
  onChange,
  onPlaceSelect,
  placeholder = "Search for a venue or address...",
  className,
  id,
  name,
  required,
  regionCode,
}: PlacesAutocompleteInputProps) {
  const [inputValue, setInputValue] = useState(value);
  const [predictions, setPredictions] = useState<Prediction[]>([]);
  const [showDropdown, setShowDropdown] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const debounceTimerRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    setInputValue(value);
  }, [value]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(event.target as Node)
      ) {
        setShowDropdown(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const fetchPredictions = async (input: string) => {
    if (!input || input.length < 3) {
      setPredictions([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const params: Record<string, string> = { input };
      const code = regionCode?.trim().toLowerCase();
      if (code && code.length === 2) {
        params.country = code;
      }

      const response = await apiClient.get(
        "/v1/integrations/google-places/autocomplete/",
        { params },
      );
      setPredictions(response.predictions || []);
      setShowDropdown(true);
    } catch (err) {
      console.error("Autocomplete error:", err);
      setError("Failed to fetch suggestions");
    } finally {
      setLoading(false);
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newVal = e.target.value;
    setInputValue(newVal);
    onChange(newVal);

    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }

    debounceTimerRef.current = setTimeout(() => {
      fetchPredictions(newVal);
    }, 300);
  };

  const handlePredictionSelect = async (prediction: Prediction) => {
    setInputValue(prediction.description);
    onChange(prediction.description);
    setShowDropdown(false);
    setLoading(true);
    setError(null);

    try {
      const response = await apiClient.get(
        "/v1/integrations/google-places/details/",
        {
          params: { place_id: prediction.place_id },
        },
      );

      if (response.result) {
        onPlaceSelect(response.result);
      } else {
        setError("Failed to fetch place details");
      }
    } catch (err) {
      console.error("Details error:", err);
      setError("Failed to fetch place details");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative w-full" ref={dropdownRef}>
      <div className="relative">
        <Input
          id={id}
          name={name}
          type="text"
          value={inputValue}
          onChange={handleInputChange}
          onFocus={() => predictions.length > 0 && setShowDropdown(true)}
          placeholder={placeholder}
          className={cn("pl-10", className)}
          required={required}
          autoComplete="off"
        />
        <div className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400">
          {loading ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Search className="h-4 w-4" />
          )}
        </div>
      </div>

      {showDropdown && (predictions.length > 0 || error) && (
        <div className="absolute z-50 mt-1 w-full rounded-md border bg-white shadow-lg shadow-gray-200/50">
          <ul className="max-h-60 overflow-auto py-1 text-sm">
            {error ? (
              <li className="px-4 py-2 text-red-500">{error}</li>
            ) : (
              predictions.map((prediction) => (
                <li
                  key={prediction.place_id}
                  onClick={() => handlePredictionSelect(prediction)}
                  className="flex cursor-pointer items-start gap-2 px-4 py-2 hover:bg-gray-50 transition-colors"
                >
                  <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" />
                  <span className="truncate">{prediction.description}</span>
                </li>
              ))
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
