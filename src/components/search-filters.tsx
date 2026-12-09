
"use client"

import { useEffect, useState } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Checkbox } from "@/components/ui/checkbox"
import { Button } from "@/components/ui/button"
import { Slider } from "@/components/ui/slider"
import type { PropertyType } from "@/lib/types"
import { X, Star } from "lucide-react"
import { useDebounce } from "@/hooks/use-debounce"
import { ScrollArea } from "@/components/ui/scroll-area"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"

const allAmenities = ["Wi-Fi", "AC", "Furnished", "Housekeeping", "TV", "Laundry", "Pool", "Gym", "Room Service", "Security", "Attached Bathroom", "CCTV", "Parking"];
const mealOptions = ['Breakfast', 'Lunch', 'Dinner'];
const propertyTypes: PropertyType[] = ['Room', 'Hotel', 'PG'];
const defaultMaxPrice = 100000;

export type AvailabilityFilterValue = 'all' | 'available' | 'booked';

type SearchFiltersProps = {
  initialLocation: string;
  maxPriceLimit?: number;
  onFilterChange: (filters: {
    location: string;
    priceRange: [number, number];
    types: PropertyType[];
    amenities: string[];
    rating: number;
    gender: string;
    availability: AvailabilityFilterValue;
  }) => void;
};

export function SearchFilters({
  onFilterChange,
  initialLocation,
  maxPriceLimit = defaultMaxPrice,
}: SearchFiltersProps) {
  const effectiveMaxPrice = Math.max(defaultMaxPrice, Math.ceil(maxPriceLimit / 5000) * 5000);
  const [location, setLocation] = useState(initialLocation);
  const [priceRange, setPriceRange] = useState<[number, number]>([0, effectiveMaxPrice]);
  const [selectedTypes, setSelectedTypes] = useState<PropertyType[]>([]);
  const [selectedAmenities, setSelectedAmenities] = useState<string[]>([]);
  const [selectedMeals, setSelectedMeals] = useState<string[]>([]);
  const [rating, setRating] = useState<number>(0);
  const [selectedGender, setSelectedGender] = useState<string>("Couple");
  const [availability, setAvailability] = useState<AvailabilityFilterValue>('all');

  useEffect(() => {
    setLocation(initialLocation);
  }, [initialLocation]);

  useEffect(() => {
    setPriceRange((prev) => {
      if (prev[1] >= defaultMaxPrice && prev[1] < effectiveMaxPrice) {
        return [prev[0], effectiveMaxPrice];
      }
      return prev;
    });
  }, [effectiveMaxPrice]);

  const debouncedLocation = useDebounce(location, 300);
  const debouncedPriceRange = useDebounce(priceRange, 400);

  useEffect(() => {
    onFilterChange({
      location: debouncedLocation,
      priceRange: debouncedPriceRange,
      types: selectedTypes,
      amenities: [...selectedAmenities, ...selectedMeals],
      rating: rating,
      gender: selectedGender,
      availability,
    });
  }, [debouncedLocation, debouncedPriceRange, selectedTypes, selectedAmenities, selectedMeals, rating, selectedGender, availability, onFilterChange]);

  const handleTypeChange = (type: PropertyType) => {
    setSelectedTypes(prev =>
      prev.includes(type) ? prev.filter(t => t !== type) : [...prev, type]
    );
  };

  const handleAmenityChange = (amenity: string) => {
    setSelectedAmenities(prev =>
      prev.includes(amenity) ? prev.filter(a => a !== amenity) : [...prev, amenity]
    );
  };

  const handleMealChange = (meal: string) => {
    setSelectedMeals(prev =>
      prev.includes(meal) ? prev.filter(m => m !== meal) : [...prev, meal]
    );
  };
  
  const resetFilters = () => {
    setLocation('');
    setPriceRange([0, effectiveMaxPrice]);
    setSelectedTypes([]);
    setSelectedAmenities([]);
    setSelectedMeals([]);
    setRating(0);
    setSelectedGender("Couple");
    setAvailability('all');
  };

  return (
    <Card className="md:sticky md:top-20">
      <CardHeader className="flex-row items-center justify-between">
        <CardTitle className="font-headline text-lg">Filters</CardTitle>
        <Button variant="ghost" size="sm" onClick={resetFilters}>
          <X className="mr-2 h-4 w-4" /> Reset
        </Button>
      </CardHeader>
      <CardContent className="p-0">
        <ScrollArea className="h-[70vh] md:h-[calc(100vh-14rem)]">
          <div className="space-y-6 p-6 pt-0 pr-8">
            <div className="space-y-2">
              <Label htmlFor="location">Location</Label>
              <Input
                id="location"
                placeholder="e.g., Salt Lake"
                value={location}
                onChange={e => setLocation(e.target.value)}
              />
            </div>
            
            <div className="space-y-2">
              <Label>Rating</Label>
              <div className="flex items-center gap-1">
                {[3, 4, 5].map((r) => (
                  <Button
                    key={r}
                    type="button"
                    variant={rating === r ? 'default' : 'outline'}
                    size="sm"
                    onClick={() => setRating((prev) => (prev === r ? 0 : r))}
                    className="flex-1"
                  >
                    {r} <Star className="ml-1.5 h-4 w-4 fill-current" />
                  </Button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <Label>Availability</Label>
              <RadioGroup
                value={availability}
                onValueChange={(v) => setAvailability(v as AvailabilityFilterValue)}
                className="space-y-2"
              >
                <div className="flex items-center space-x-2">
                  <RadioGroupItem value="all" id="avail-all" />
                  <Label htmlFor="avail-all" className="font-normal">All (Available, Booked &amp; Pre-Booked)</Label>
                </div>
                <div className="flex items-center space-x-2">
                  <RadioGroupItem value="available" id="avail-open" />
                  <Label htmlFor="avail-open" className="font-normal">Available Now</Label>
                </div>
                <div className="flex items-center space-x-2">
                  <RadioGroupItem value="booked" id="avail-booked" />
                  <Label htmlFor="avail-booked" className="font-normal">Booked &amp; Pre-Booked</Label>
                </div>
              </RadioGroup>
            </div>

            <div className="space-y-2">
              <Label>Price Range</Label>
              <Slider
                min={0}
                max={effectiveMaxPrice}
                step={1000}
                value={priceRange}
                onValueChange={value => setPriceRange(value as [number, number])}
              />
              <div className="flex justify-between text-sm text-muted-foreground">
                <span>₹{priceRange[0].toLocaleString('en-IN')}</span>
                <span>{priceRange[1] >= effectiveMaxPrice ? `₹${priceRange[1].toLocaleString('en-IN')}+` : `₹${priceRange[1].toLocaleString('en-IN')}`}</span>
              </div>
            </div>

            <div className="space-y-2">
              <Label>Gender</Label>
              <RadioGroup
                value={selectedGender}
                onValueChange={setSelectedGender}
                className="space-y-2"
              >
                <div className="flex items-center space-x-2">
                  <RadioGroupItem value="Couple" id="gender-couple" />
                  <Label htmlFor="gender-couple" className="font-normal">All / Couple</Label>
                </div>
                <div className="flex items-center space-x-2">
                  <RadioGroupItem value="Boys" id="gender-boys" />
                  <Label htmlFor="gender-boys" className="font-normal">Boys</Label>
                </div>
                <div className="flex items-center space-x-2">
                  <RadioGroupItem value="Girls" id="gender-girls" />
                  <Label htmlFor="gender-girls" className="font-normal">Girls</Label>
                </div>
              </RadioGroup>
            </div>

            <div className="space-y-2">
              <Label>Property Type</Label>
              <div className="space-y-2">
                {propertyTypes.map(type => (
                  <div key={type} className="flex items-center space-x-2">
                    <Checkbox
                      id={type}
                      checked={selectedTypes.includes(type)}
                      onCheckedChange={() => handleTypeChange(type)}
                    />
                    <Label htmlFor={type} className="font-normal">
                      {type}
                    </Label>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <Label>Meals</Label>
              <div className="space-y-2">
                {mealOptions.map(meal => (
                  <div key={meal} className="flex items-center space-x-2">
                    <Checkbox
                      id={meal}
                      checked={selectedMeals.includes(meal)}
                      onCheckedChange={() => handleMealChange(meal)}
                    />
                    <Label htmlFor={meal} className="font-normal">
                      {meal}
                    </Label>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <Label>Amenities</Label>
              <div className="space-y-2">
                {allAmenities.filter(a => !mealOptions.includes(a)).map(amenity => (
                  <div key={amenity} className="flex items-center space-x-2">
                    <Checkbox
                      id={amenity}
                      checked={selectedAmenities.includes(amenity)}
                      onCheckedChange={() => handleAmenityChange(amenity)}
                    />
                    <Label htmlFor={amenity} className="font-normal">
                      {amenity}
                    </Label>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </ScrollArea>
      </CardContent>
    </Card>
  );
}
