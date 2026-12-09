
import type { Property } from '@/lib/types';
import type { UserProfile } from '@/firebase/auth/use-user';
import { KOLKATA_CENTER, calculateDistanceKm, resolvePropertyCoordinates } from '@/lib/geo';

const rawMockProperties: Property[] = [
  {
    id: 'mock-1',
    title: 'Spacious Room in Ballygunge',
    type: 'Room',
    location: 'Ballygunge, Kolkata',
    price: 8000,
    amenities: ['Wi-Fi', 'AC', 'Furnished', 'Attached Bathroom', 'CCTV'],
    description: 'A large, well-lit room in a quiet residential area. Perfect for students looking for a peaceful study environment.',
    images: ['property-1', 'property-2'],
    landlordId: 'mock-landlord-1',
    availableFrom: new Date('2024-08-01').toISOString(),
    verified: true,
    rating: 5,
    gender: 'Co-ed',
    isAppChoice: true,
  },
  {
    id: 'mock-2',
    title: 'Premium Hotel for Students',
    type: 'Hotel',
    location: 'New Town, Kolkata',
    price: 12000,
    amenities: ['Wi-Fi', 'AC', 'Housekeeping', 'Room Service', 'TV', 'Breakfast'],
    description: 'Comfortable and secure hotel rooms designed for students. Includes daily cleaning and optional meal plans.',
    images: ['property-3', 'property-4'],
    landlordId: 'mock-landlord-2',
    availableFrom: new Date('2024-07-25').toISOString(),
    verified: false,
    rating: 4,
    gender: 'Co-ed',
    rooms: [
      { id: '101', type: 'Standard Single', price: 12000, amenities: ['TV'], image: 'property-5' },
      { id: '102', type: 'Deluxe Double', price: 15000, amenities: ['TV', 'Mini-fridge'], image: 'property-6' }
    ]
  },
  {
    id: 'mock-3',
    title: 'Budget PG near College Street',
    type: 'PG',
    location: 'College Street, Kolkata',
    price: 6000,
    amenities: ['Wi-Fi', 'Breakfast', 'Dinner', 'Laundry', 'Security'],
    description: 'Affordable paying guest accommodation in the heart of the book-lovers paradise. Walking distance from major colleges.',
    images: ['property-7', 'property-8'],
    landlordId: 'mock-landlord-3',
    availableFrom: new Date('2024-08-15').toISOString(),
    verified: true,
    rating: 3,
    gender: 'Co-ed',
    rooms: [
        { id: 'A1', type: '4-Bed Dorm', price: 6000, amenities: ['Shared Bathroom'], image: 'property-9' },
        { id: 'B2', type: '2-Bed Sharing', price: 7500, amenities: ['Attached Bathroom'], image: 'property-10' }
    ]
  },
    {
    id: 'mock-4',
    title: 'Single Room for Rent',
    type: 'Room',
    location: 'Gariahat, Kolkata',
    price: 7500,
    amenities: ['Wi-Fi', 'Furnished', 'Security', 'Attached Bathroom'],
    description: 'A cozy single room available for rent in the bustling Gariahat area. Excellent connectivity and market access.',
    images: ['property-11', 'property-12'],
    landlordId: 'mock-landlord-1',
    availableFrom: new Date('2024-09-01').toISOString(),
    verified: false,
    rating: 4,
    gender: 'Co-ed',
  },
  {
    id: 'mock-5',
    title: 'Luxury PG in Salt Lake',
    type: 'PG',
    location: 'Salt Lake, Kolkata',
    price: 10000,
    amenities: ['Wi-Fi', 'AC', 'Furnished', 'Housekeeping', 'Gym', 'Dinner', 'CCTV'],
    description: 'Experience premium living in this modern PG with all amenities. Located in the tech hub of Salt Lake Sector V.',
    images: ['property-13', 'property-14'],
    landlordId: 'mock-landlord-2',
    availableFrom: new Date().toISOString(),
    verified: true,
    rating: 5,
    gender: 'Co-ed',
    isAppChoice: true,
    rooms: [
      { id: 'S-1', type: 'Single AC', price: 12000, amenities: ['TV'], image: 'property-15' },
      { id: 'D-1', type: 'Double Sharing AC', price: 10000, amenities: [], image: 'property-16' }
    ]
  },
    {
    id: 'mock-6',
    title: 'Hotel Room with a View',
    type: 'Hotel',
    location: 'Esplanade, Kolkata',
    price: 18000,
    amenities: ['Wi-Fi', 'AC', 'Room Service', 'TV', 'Pool', 'Breakfast', 'Gym'],
    description: 'Enjoy a stunning view of the city from our hotel room. Centrally located with easy access to all major attractions.',
    images: ['property-17', 'property-18'],
    landlordId: 'mock-landlord-3',
    availableFrom: new Date('2024-07-20').toISOString(),
    verified: false,
    rating: 4,
    gender: 'Co-ed',
    rooms: [
      { id: '201', type: 'City View King', price: 18000, amenities: ['Bathtub'], image: 'property-19' },
      { id: '202', type: 'City View Twin', price: 19000, amenities: [], image: 'property-20' }
    ]
  },
  {
    id: 'mock-7',
    title: 'Private Room near Jadavpur Uni',
    type: 'Room',
    location: 'Jadavpur, Kolkata',
    price: 5500,
    amenities: ['Wi-Fi', 'Furnished', 'Attached Bathroom'],
    description: 'A simple, clean private room ideal for students of Jadavpur University. Very close to campus.',
    images: ['property-1', 'property-3'],
    landlordId: 'mock-landlord-1',
    availableFrom: new Date('2024-08-05').toISOString(),
    verified: true,
    rating: 3,
    gender: 'Co-ed',
  },
  {
    id: 'mock-8',
    title: 'Girls PG in Bhawanipur',
    type: 'PG',
    location: 'Bhawanipur, Kolkata',
    price: 8500,
    amenities: ['Wi-Fi', 'AC', 'Lunch', 'Dinner', 'Security', 'Housekeeping', 'CCTV'],
    description: 'A safe and comfortable PG exclusively for female students, with meal options included.',
    images: ['property-2', 'property-5'],
    landlordId: 'mock-landlord-2',
    availableFrom: new Date('2024-08-10').toISOString(),
    verified: true,
    rating: 4,
    gender: 'Girls',
    rooms: [
      { id: '1A', type: '3-Bed Sharing', price: 8500, amenities: [], image: 'property-6' },
      { id: '2B', type: '2-Bed Sharing AC', price: 9500, amenities: ['AC'], image: 'property-7' }
    ]
  },
  {
    id: 'mock-9',
    title: 'Serviced Apartment Hotel',
    type: 'Hotel',
    location: 'Rajarhat, Kolkata',
    price: 14000,
    amenities: ['Wi-Fi', 'AC', 'Kitchenette', 'Gym', 'Pool', 'Parking'],
    description: 'A fully-equipped serviced apartment for long-term stays. Offers the comfort of a home with the amenities of a hotel.',
    images: ['property-8', 'property-9'],
    landlordId: 'mock-landlord-3',
    availableFrom: new Date('2024-09-10').toISOString(),
    verified: false,
    rating: 5,
    gender: 'Co-ed',
    isAppChoice: true,
    rooms: [
        { id: '501', type: 'Studio Apartment', price: 14000, amenities: ['Kitchenette'], image: 'property-10' },
        { id: '502', type: '1-BHK Apartment', price: 18000, amenities: ['Kitchenette', 'Balcony'], image: 'property-11' }
    ]
  },
  {
    id: 'mock-10',
    title: 'Shared Room for Boys',
    type: 'Room',
    location: 'Tollygunge, Kolkata',
    price: 4000,
    amenities: ['Wi-Fi', 'Furnished', 'Security'],
    description: 'A shared room in a spacious flat, perfect for students on a tight budget. Close to metro station.',
    images: ['property-12', 'property-13'],
    landlordId: 'mock-landlord-1',
    availableFrom: new Date('2024-08-20').toISOString(),
    verified: false,
    rating: 3,
    gender: 'Boys',
  },
  {
    id: 'mock-11',
    title: 'Executive PG for Professionals',
    type: 'PG',
    location: 'Salt Lake, Kolkata',
    price: 11000,
    amenities: ['Wi-Fi', 'AC', 'Furnished', 'Breakfast', 'Lunch', 'Dinner', 'Laundry', 'Parking'],
    description: 'High-quality PG accommodation with all facilities for working professionals and students in Salt Lake Sector V.',
    images: ['property-14', 'property-15'],
    landlordId: 'mock-landlord-2',
    availableFrom: new Date('2024-07-28').toISOString(),
    verified: true,
    rating: 5,
    gender: 'Co-ed',
     rooms: [
        { id: 'P-01', type: 'Private AC Room', price: 15000, amenities: ['AC', 'TV'], image: 'property-16' },
        { id: 'P-02', type: 'Twin Sharing AC Room', price: 11000, amenities: ['AC'], image: 'property-17' }
    ]
  },
  {
    id: 'mock-12',
    title: 'Heritage Hotel Experience',
    type: 'Hotel',
    location: 'Shyambazar, Kolkata',
    price: 9000,
    amenities: ['Wi-Fi', 'Room Service', 'Breakfast', 'AC'],
    description: 'Stay in a beautiful heritage property in North Kolkata and experience the old-world charm of the city.',
    images: ['property-18', 'property-19'],
    landlordId: 'mock-landlord-3',
    availableFrom: new Date('2024-08-01').toISOString(),
    verified: true,
    rating: 4,
    gender: 'Co-ed',
    rooms: [
        { id: 'R-1', type: 'Maharaja Suite', price: 12000, amenities: ['Balcony'], image: 'property-20' },
        { id: 'R-2', type: 'Classic Double', price: 9000, amenities: [], image: 'property-1' }
    ]
  },
  {
    id: 'mock-13',
    title: 'Studio Apartment near Airport',
    type: 'Room',
    location: 'Dum Dum, Kolkata',
    price: 9500,
    amenities: ['Wi-Fi', 'AC', 'Furnished', 'Kitchenette', 'Attached Bathroom'],
    description: 'Modern studio apartment with a small kitchen. Ideal for frequent flyers or airport professionals.',
    images: ['property-2', 'property-3'],
    landlordId: 'mock-landlord-1',
    availableFrom: new Date('2024-09-01').toISOString(),
    verified: false,
    rating: 4,
    gender: 'Co-ed',
  },
  {
    id: 'mock-14',
    title: 'Affordable PG in Behala',
    type: 'PG',
    location: 'Behala, Kolkata',
    price: 4500,
    amenities: ['Wi-Fi', 'Security', 'Dinner'],
    description: 'A no-frills, budget-friendly PG for students. Well-connected by public transport.',
    images: ['property-4', 'property-5'],
    landlordId: 'mock-landlord-2',
    availableFrom: new Date('2024-08-01').toISOString(),
    verified: false,
    rating: 3,
    gender: 'Co-ed',
    rooms: [
        { id: '1', type: '4-Bed Dorm', price: 4500, amenities: [], image: 'property-6' }
    ]
  },
  {
    id: 'mock-15',
    title: 'Room with Park View',
    type: 'Room',
    location: 'Alipore, Kolkata',
    price: 15000,
    amenities: ['AC', 'Furnished', 'Balcony', 'Attached Bathroom', 'Parking'],
    description: 'A premium room overlooking a lush green park in the upscale Alipore area.',
    images: ['property-7', 'property-8'],
    landlordId: 'mock-landlord-3',
    availableFrom: new Date('2024-09-01').toISOString(),
    verified: true,
    rating: 5,
    gender: 'Co-ed',
  },
  {
    id: 'mock-16',
    title: 'Boutique Hotel in Park Street',
    type: 'Hotel',
    location: 'Park Street, Kolkata',
    price: 16000,
    amenities: ['Wi-Fi', 'AC', 'Room Service', 'TV', 'Breakfast', 'Dinner'],
    description: 'Stay in the heart of Kolkata\'s nightlife and food district. Perfect for short-term stays.',
    images: ['property-9', 'property-10'],
    landlordId: 'mock-landlord-1',
    availableFrom: new Date().toISOString(),
    verified: true,
    rating: 4,
    gender: 'Co-ed',
    rooms: [
        { id: 'B-1', type: 'Boutique Queen', price: 16000, amenities: ['Mini-bar'], image: 'property-11' }
    ]
  },
  {
    id: 'mock-17',
    title: 'Student Hostel in Sealdah',
    type: 'PG',
    location: 'Sealdah, Kolkata',
    price: 3500,
    amenities: ['Bunk Beds', 'Dinner', 'Lunch', 'Security'],
    description: 'Basic and affordable hostel accommodation for students, very close to Sealdah station.',
    images: ['property-12', 'property-13'],
    landlordId: 'mock-landlord-2',
    availableFrom: new Date('2024-08-15').toISOString(),
    verified: false,
    rating: 2,
    gender: 'Co-ed',
     rooms: [
        { id: 'Dorm-A', type: '8-Bed Dorm', price: 3500, amenities: [], image: 'property-14' }
    ]
  },
  {
    id: 'mock-18',
    title: 'Independent Room in Howrah',
    type: 'Room',
    location: 'Howrah, Kolkata',
    price: 5000,
    amenities: ['Fan', 'Attached Bathroom', 'Wi-Fi'],
    description: 'An independent room on the other side of the river. Close to Howrah station.',
    images: ['property-15', 'property-16'],
    landlordId: 'mock-landlord-3',
    availableFrom: new Date('2024-08-01').toISOString(),
    verified: false,
    rating: 3,
    gender: 'Co-ed',
  },
  {
    id: 'mock-19',
    title: 'Modern PG for IT Professionals',
    type: 'PG',
    location: 'Salt Lake Sector V, Kolkata',
    price: 12500,
    amenities: ['Wi-Fi', 'AC', 'Breakfast', 'Lunch', 'Dinner', 'Laundry', 'Gym', 'CCTV'],
    description: 'High-end PG accommodation with all facilities for professionals working in the IT sector.',
    images: ['property-17', 'property-18'],
    landlordId: 'mock-landlord-1',
    availableFrom: new Date('2024-07-20').toISOString(),
    verified: true,
    rating: 5,
    gender: 'Co-ed',
    isAppChoice: true,
     rooms: [
        { id: 'E-101', type: 'Executive Single', price: 15000, amenities: ['AC', 'TV'], image: 'property-19' },
        { id: 'E-102', type: 'Executive Twin', price: 12500, amenities: ['AC'], image: 'property-20' }
    ]
  },
  {
    id: 'mock-20',
    title: 'Cozy Hotel Near Airport',
    type: 'Hotel',
    location: 'Dum Dum, Kolkata',
    price: 7000,
    amenities: ['AC', 'Room Service', 'Breakfast', 'Parking'],
    description: 'A comfortable hotel with easy access to the airport, ideal for transit passengers or students.',
    images: ['property-1', 'property-4'],
    landlordId: 'mock-landlord-2',
    availableFrom: new Date().toISOString(),
    verified: true,
    rating: 4,
    gender: 'Co-ed',
     rooms: [
        { id: 'A-1', type: 'Standard Room', price: 7000, amenities: [], image: 'property-2' }
    ]
  },
  {
    id: 'mock-21',
    title: 'Room in a Quiet Joka Neighborhood',
    type: 'Room',
    location: 'Joka, Kolkata',
    price: 4800,
    amenities: ['Wi-Fi', 'Furnished', 'Attached Bathroom'],
    description: 'Peaceful room for students of IIM Calcutta, located in a quiet residential area.',
    images: ['property-3', 'property-5'],
    landlordId: 'mock-landlord-3',
    availableFrom: new Date('2024-08-10').toISOString(),
    verified: true,
    rating: 4,
    gender: 'Co-ed',
  },
  {
    id: 'mock-22',
    title: 'PG with Homemade Food',
    type: 'PG',
    location: 'Garia, Kolkata',
    price: 7000,
    amenities: ['Wi-Fi', 'Breakfast', 'Lunch', 'Dinner', 'Housekeeping'],
    description: 'A homely PG that offers delicious, home-cooked meals. Perfect for students who miss home.',
    images: ['property-6', 'property-7'],
    landlordId: 'mock-landlord-1',
    availableFrom: new Date('2024-08-01').toISOString(),
    verified: true,
    rating: 5,
    gender: 'Co-ed',
     rooms: [
        { id: 'G-1', type: 'Twin Sharing', price: 7000, amenities: [], image: 'property-8' }
    ]
  },
  {
    id: 'mock-23',
    title: 'Luxury Stay at a 5-Star Hotel',
    type: 'Hotel',
    location: 'EM Bypass, Kolkata',
    price: 25000,
    amenities: ['Pool', 'Gym', 'Wi-Fi', 'AC', 'Breakfast', 'Dinner'],
    description: 'Indulge in luxury with a stay at one of Kolkata\'s finest hotels.',
    images: ['property-9', 'property-10'],
    landlordId: 'mock-landlord-2',
    availableFrom: new Date().toISOString(),
    verified: true,
    rating: 5,
    gender: 'Co-ed',
     rooms: [
        { id: 'LX-1', type: 'Luxury King Suite', price: 25000, amenities: ['Pool View', 'Jacuzzi'], image: 'property-11' }
    ]
  },
  {
    id: 'mock-24',
    title: 'Simple Room in North Kolkata',
    type: 'Room',
    location: 'Shyambazar, Kolkata',
    price: 4200,
    amenities: ['Fan', 'Shared Bathroom'],
    description: 'A basic room in a traditional North Kolkata house. Experience the old city charm.',
    images: ['property-12', 'property-13'],
    landlordId: 'mock-landlord-3',
    availableFrom: new Date('2024-09-01').toISOString(),
    verified: false,
    rating: 2,
    gender: 'Co-ed',
  },
  {
    id: 'mock-25',
    title: 'PG for Medical Students',
    type: 'PG',
    location: 'Bhawanipur, Kolkata',
    price: 9000,
    amenities: ['Wi-Fi', 'AC', 'Security', 'Attached Bathroom', 'CCTV'],
    description: 'A PG accommodation located close to major hospitals, ideal for medical students.',
    images: ['property-14', 'property-15'],
    landlordId: 'mock-landlord-1',
    availableFrom: new Date('2024-08-05').toISOString(),
    verified: true,
    rating: 4,
    gender: 'Co-ed',
     rooms: [
        { id: 'M-1', type: 'Single Room', price: 10000, amenities: [], image: 'property-16' },
        { id: 'M-2', type: 'Twin Sharing', price: 9000, amenities: [], image: 'property-17' }
    ]
  },
  {
    id: 'mock-26',
    title: 'Business Hotel in New Town',
    type: 'Hotel',
    location: 'New Town, Kolkata',
    price: 11000,
    amenities: ['Wi-Fi', 'AC', 'Breakfast', 'Parking', 'Room Service'],
    description: 'A hotel tailored for business travelers and students on internships in the New Town area.',
    images: ['property-18', 'property-19'],
    landlordId: 'mock-landlord-2',
    availableFrom: new Date().toISOString(),
    verified: true,
    rating: 4,
    gender: 'Co-ed',
     rooms: [
        { id: 'C-1', type: 'Corporate Single', price: 11000, amenities: ['Work Desk'], image: 'property-20' }
    ]
  },
  {
    id: 'mock-27',
    title: 'Attic Room with a View',
    type: 'Room',
    location: 'Lake Gardens, Kolkata',
    price: 6500,
    amenities: ['Wi-Fi', 'AC', 'Attached Bathroom'],
    description: 'A unique and cozy attic room with a nice view of the southern Kolkata lakes.',
    images: ['property-1', 'property-5'],
    landlordId: 'mock-landlord-3',
    availableFrom: new Date('2024-08-20').toISOString(),
    verified: false,
    rating: 3,
    gender: 'Co-ed',
  },
  {
    id: 'mock-28',
    title: 'Affordable Twin-Sharing PG',
    type: 'PG',
    location: 'Tollygunge, Kolkata',
    price: 5000,
    amenities: ['Wi-Fi', 'Furnished', 'Lunch', 'Dinner', 'Security'],
    description: 'Budget-friendly twin-sharing PG rooms near the Tollygunge metro station.',
    images: ['property-2', 'property-6'],
    landlordId: 'mock-landlord-1',
    availableFrom: new Date('2024-08-10').toISOString(),
    verified: true,
    rating: 3,
    gender: 'Co-ed',
     rooms: [
        { id: 'T-A', type: 'Twin Sharing', price: 5000, amenities: [], image: 'property-3' }
    ]
  },
  {
    id: 'mock-29',
    title: 'Guest House near Howrah Bridge',
    type: 'Hotel',
    location: 'Howrah, Kolkata',
    price: 6000,
    amenities: ['AC', 'TV', 'Room Service'],
    description: 'A simple guest house offering clean rooms and a spectacular view of the Howrah Bridge.',
    images: ['property-4', 'property-7'],
    landlordId: 'mock-landlord-2',
    availableFrom: new Date('2024-07-30').toISOString(),
    verified: false,
    rating: 3,
    gender: 'Co-ed',
     rooms: [
        { id: 'GH-1', type: 'Bridge View', price: 6000, amenities: [], image: 'property-5' }
    ]
  },
  {
    id: 'mock-30',
    title: 'Full Apartment for Rent',
    type: 'Room',
    location: 'Rajarhat, Kolkata',
    price: 22000,
    amenities: ['Wi-Fi', 'Kitchenette', 'AC', 'Furnished', 'Parking', 'Attached Bathroom'],
    description: 'A full 2BHK apartment available for rent, suitable for a group of students.',
    images: ['property-8', 'property-10'],
    landlordId: 'mock-landlord-3',
    availableFrom: new Date('2024-09-01').toISOString(),
    verified: true,
    rating: 5,
    gender: 'Co-ed',
  },
  {
    id: 'mock-31',
    title: 'Men\'s PG in Salt Lake',
    type: 'PG',
    location: 'Salt Lake, Kolkata',
    price: 7500,
    amenities: ['Wi-Fi', 'Security', 'Breakfast', 'Dinner', 'Housekeeping'],
    description: 'A well-maintained PG for boys in a prime location in Salt Lake.',
    images: ['property-9', 'property-11'],
    landlordId: 'mock-landlord-1',
    availableFrom: new Date('2024-08-01').toISOString(),
    verified: true,
    rating: 4,
    gender: 'Boys',
     rooms: [
        { id: 'B-1', type: 'Twin Sharing', price: 7500, amenities: [], image: 'property-12' }
    ]
  },
  {
    id: 'mock-32',
    title: 'Homestay with a Bengali Family',
    type: 'Room',
    location: 'Gariahat, Kolkata',
    price: 8500,
    amenities: ['Wi-Fi', 'Breakfast', 'Lunch', 'Dinner', 'Attached Bathroom'],
    description: 'Experience authentic Bengali culture by staying with a local family.',
    images: ['property-13', 'property-14'],
    landlordId: 'mock-landlord-2',
    availableFrom: new Date('2024-08-15').toISOString(),
    verified: true,
    rating: 5,
    gender: 'Co-ed',
  },
  {
    id: 'mock-33',
    title: 'Backpacker\'s Hostel',
    type: 'Hotel',
    location: 'Sudder Street, Kolkata',
    price: 1500,
    amenities: ['Wi-Fi', 'Lockers', 'Shared Bathroom'],
    description: 'A lively and cheap hostel for backpackers and travelers in the heart of the city.',
    images: ['property-15', 'property-16'],
    landlordId: 'mock-landlord-3',
    availableFrom: new Date().toISOString(),
    verified: false,
    rating: 3,
    gender: 'Co-ed',
     rooms: [
        { id: 'Dorm-X', type: '12-Bed Mixed Dorm', price: 1500, amenities: [], image: 'property-17' }
    ]
  },
  {
    id: 'mock-34',
    title: 'PG Near Presidency University',
    type: 'PG',
    location: 'College Street, Kolkata',
    price: 6800,
    amenities: ['Wi-Fi', 'Security', 'Dinner'],
    description: 'A PG focused on providing a good study environment for students of Presidency University.',
    images: ['property-18', 'property-19'],
    landlordId: 'mock-landlord-1',
    availableFrom: new Date('2024-08-01').toISOString(),
    verified: true,
    rating: 4,
    gender: 'Co-ed',
     rooms: [
        { id: 'PU-1', type: '3-Bed Sharing', price: 6800, amenities: [], image: 'property-20' }
    ]
  },
  {
    id: 'mock-35',
    title: 'Room with a Terrace Garden',
    type: 'Room',
    location: 'New Alipore, Kolkata',
    price: 10000,
    amenities: ['AC', 'Furnished', 'Attached Bathroom', 'Wi-Fi'],
    description: 'A beautiful room with access to a rooftop terrace garden.',
    images: ['property-1', 'property-6'],
    landlordId: 'mock-landlord-2',
    availableFrom: new Date('2024-09-01').toISOString(),
    verified: true,
    rating: 5,
    gender: 'Co-ed',
  },
  {
    id: 'mock-36',
    title: 'Hotel with Rooftop Pool',
    type: 'Hotel',
    location: 'Park Street, Kolkata',
    price: 19000,
    amenities: ['Wi-Fi', 'AC', 'Pool', 'Breakfast', 'Dinner'],
    description: 'Enjoy a swim with a view of the Kolkata skyline.',
    images: ['property-2', 'property-7'],
    landlordId: 'mock-landlord-3',
    availableFrom: new Date().toISOString(),
    verified: true,
    rating: 5,
    gender: 'Co-ed',
    isAppChoice: true,
     rooms: [
        { id: 'Pool-Side', type: 'King Room', price: 19000, amenities: ['Pool access'], image: 'property-8' }
    ]
  },
  {
    id: 'mock-37',
    title: 'Spacious PG for Girls',
    type: 'PG',
    location: 'Jadavpur, Kolkata',
    price: 9500,
    amenities: ['Wi-Fi', 'AC', 'Attached Bathroom', 'Security', 'Housekeeping', 'CCTV'],
    description: 'Private rooms available in a PG near Jadavpur University.',
    images: ['property-3', 'property-9'],
    landlordId: 'mock-landlord-1',
    availableFrom: new Date('2024-08-10').toISOString(),
    verified: true,
    rating: 4,
    gender: 'Girls',
     rooms: [
        { id: 'JU-1', type: 'Single AC Room', price: 9500, amenities: ['AC'], image: 'property-10' }
    ]
  },
  {
    id: 'mock-38',
    title: 'Furnished Studio near Behala Chowrasta',
    type: 'Room',
    location: 'Behala, Kolkata',
    price: 7200,
    amenities: ['Furnished', 'Kitchenette', 'AC', 'Attached Bathroom'],
    description: 'A compact, fully furnished studio apartment in Behala.',
    images: ['property-4', 'property-11'],
    landlordId: 'mock-landlord-2',
    availableFrom: new Date('2024-08-01').toISOString(),
    verified: false,
    rating: 3,
    gender: 'Co-ed',
  },
  {
    id: 'mock-39',
    title: 'Luxury Hotel near Victoria Memorial',
    type: 'Hotel',
    location: 'Alipore, Kolkata',
    price: 22000,
    amenities: ['Wi-Fi', 'AC', 'Pool', 'Gym', 'Breakfast', 'Dinner'],
    description: 'A luxurious hotel located a short distance from the iconic Victoria Memorial.',
    images: ['property-5', 'property-12'],
    landlordId: 'mock-landlord-3',
    availableFrom: new Date().toISOString(),
    verified: true,
    rating: 5,
    gender: 'Co-ed',
     rooms: [
        { id: 'VM-1', type: 'Victoria Suite', price: 22000, amenities: ['Memorial view'], image: 'property-13' }
    ]
  },
  {
    id: 'mock-40',
    title: 'Basic PG for Boys',
    type: 'PG',
    location: 'Sealdah, Kolkata',
    price: 4000,
    amenities: ['Fan', 'Shared Bathroom', 'Dinner', 'Lunch'],
    description: 'An extremely budget-friendly PG for boys who need a place to crash.',
    images: ['property-6', 'property-14'],
    landlordId: 'mock-landlord-1',
    availableFrom: new Date('2024-08-15').toISOString(),
    verified: false,
    rating: 2,
    gender: 'Boys',
     rooms: [
        { id: 'S-Dorm', type: '6-Bed Dorm', price: 4000, amenities: [], image: 'property-15' }
    ]
  },
  {
    id: 'mock-41',
    title: 'Room with Balcony',
    type: 'Room',
    location: 'Salt Lake, Kolkata',
    price: 8800,
    amenities: ['Wi-Fi', 'AC', 'Balcony', 'Attached Bathroom', 'Parking'],
    description: 'A well-ventilated room with a private balcony in a quiet part of Salt Lake.',
    images: ['property-16', 'property-17'],
    landlordId: 'mock-landlord-2',
    availableFrom: new Date('2024-08-01').toISOString(),
    verified: true,
    rating: 4,
    gender: 'Co-ed',
  },
  {
    id: 'mock-42',
    title: 'Eco-friendly Hotel',
    type: 'Hotel',
    location: 'Rajarhat, Kolkata',
    price: 13000,
    amenities: ['Wi-Fi', 'AC', 'Breakfast', 'Pool'],
    description: 'A unique hotel focused on sustainability and eco-friendly practices.',
    images: ['property-18', 'property-19'],
    landlordId: 'mock-landlord-3',
    availableFrom: new Date('2024-09-01').toISOString(),
    verified: true,
    rating: 5,
    gender: 'Co-ed',
     rooms: [
        { id: 'Eco-1', type: 'Green Room', price: 13000, amenities: [], image: 'property-20' }
    ]
  },
  {
    id: 'mock-43',
    title: 'Spacious PG for Girls',
    type: 'PG',
    location: 'Gariahat, Kolkata',
    price: 9200,
    amenities: ['Wi-Fi', 'AC', 'Breakfast', 'Lunch', 'Dinner', 'Security', 'CCTV'],
    description: 'A spacious and secure PG for girls in the shopping hub of Gariahat.',
    images: ['property-1', 'property-8'],
    landlordId: 'mock-landlord-1',
    availableFrom: new Date('2024-08-10').toISOString(),
    verified: true,
    rating: 4,
    gender: 'Girls',
     rooms: [
        { id: 'GH-A', type: 'Twin Sharing AC', price: 9200, amenities: ['AC'], image: 'property-2' }
    ]
  },
  {
    id: 'mock-44',
    title: 'Room in Artist\'s Home',
    type: 'Room',
    location: 'Bagbazar, Kolkata',
    price: 7000,
    amenities: ['Wi-Fi', 'Attached Bathroom'],
    description: 'Stay in the home of a local artist and immerse yourself in the cultural vibes of North Kolkata.',
    images: ['property-3', 'property-10'],
    landlordId: 'mock-landlord-2',
    availableFrom: new Date('2024-08-01').toISOString(),
    verified: false,
    rating: 4,
    gender: 'Co-ed',
  },
  {
    id: 'mock-45',
    title: 'Airport Transit Hotel',
    type: 'Hotel',
    location: 'Dum Dum, Kolkata',
    price: 5500,
    amenities: ['AC', 'Room Service', 'Wi-Fi'],
    description: 'Simple and convenient hotel for short stays and airport transits.',
    images: ['property-4', 'property-11'],
    landlordId: 'mock-landlord-3',
    availableFrom: new Date().toISOString(),
    verified: false,
    rating: 3,
    gender: 'Co-ed',
     rooms: [
        { id: 'T-1', type: 'Transit Single', price: 5500, amenities: [], image: 'property-12' }
    ]
  },
  {
    id: 'mock-46',
    title: 'PG near Ruby Hospital',
    type: 'PG',
    location: 'EM Bypass, Kolkata',
    price: 8000,
    amenities: ['Wi-Fi', 'AC', 'Attached Bathroom', 'Lunch', 'Dinner'],
    description: 'Convenient PG accommodation for medical students and staff of Ruby General Hospital.',
    images: ['property-5', 'property-13'],
    landlordId: 'mock-landlord-1',
    availableFrom: new Date('2024-08-20').toISOString(),
    verified: true,
    rating: 4,
    gender: 'Co-ed',
     rooms: [
        { id: 'EM-1', type: 'Twin Sharing', price: 8000, amenities: [], image: 'property-14' }
    ]
  },
  {
    id: 'mock-47',
    title: 'Lake-facing Room',
    type: 'Room',
    location: 'Lake Gardens, Kolkata',
    price: 11500,
    amenities: ['AC', 'Balcony', 'Attached Bathroom', 'Parking'],
    description: 'A premium room with a direct view of the serene Rabindra Sarobar lake.',
    images: ['property-6', 'property-15'],
    landlordId: 'mock-landlord-2',
    availableFrom: new Date('2024-09-01').toISOString(),
    verified: true,
    rating: 5,
    gender: 'Co-ed',
  },
  {
    id: 'mock-48',
    title: 'Old Kolkata Charm Hotel',
    type: 'Hotel',
    location: 'Shyambazar, Kolkata',
    price: 8200,
    amenities: ['Wi-Fi', 'AC', 'Breakfast', 'Room Service'],
    description: 'Experience the charm of old Calcutta in this heritage-style hotel serving authentic Bengali food.',
    images: ['property-7', 'property-16'],
    landlordId: 'mock-landlord-3',
    availableFrom: new Date('2024-08-01').toISOString(),
    verified: true,
    rating: 4,
    gender: 'Co-ed',
     rooms: [
        { id: 'Old-1', type: 'Classic Room', price: 8200, amenities: [], image: 'property-17' }
    ]
  },
  {
    id: 'mock-49',
    title: 'PG with Gym access',
    type: 'PG',
    location: 'Alipore, Kolkata',
    price: 13000,
    amenities: ['Wi-Fi', 'AC', 'Gym', 'Breakfast', 'Lunch', 'Dinner', 'CCTV'],
    description: 'A premium PG for the health-conscious student, with an in-house gym.',
    images: ['property-8', 'property-18'],
    landlordId: 'mock-landlord-1',
    availableFrom: new Date('2024-08-05').toISOString(),
    verified: true,
    rating: 5,
    gender: 'Co-ed',
     rooms: [
        { id: 'Gym-A', type: 'Single AC', price: 13000, amenities: ['Gym access'], image: 'property-19' }
    ]
  },
  {
    id: 'mock-50',
    title: 'Private Studio for Creatives',
    type: 'Room',
    location: 'Park Circus, Kolkata',
    price: 9800,
    amenities: ['Wi-Fi', 'AC', 'Attached Bathroom'],
    description: 'A bright and inspiring studio room, perfect for designers, writers, and other creative students.',
    images: ['property-9', 'property-20'],
    landlordId: 'mock-landlord-2',
    availableFrom: new Date('2024-08-15').toISOString(),
    verified: false,
    rating: 4,
    gender: 'Co-ed',
  }
];

const HOTEL_ROOM_IMAGE_IDS = [
  'property-8',  // Luxury 5-star king hotel room
  'property-5',  // Executive high-rise business hotel room
  'property-11', // Balcony suite hotel room
  'property-12', // Heritage Kolkata teak hotel room
  'property-2',  // Warm boutique hotel suite
  'property-4',  // Modern hotel twin bedroom
] as const;

const PG_ROOM_IMAGE_IDS = [
  'property-6',  // Executive AC twin PG room
  'property-10', // Girls modern PG twin bedroom
  'property-3',  // Twin-sharing PG room
  'property-9',  // Student PG bunk dorm room
  'property-7',  // Furnished studio PG room
  'property-1',  // Deluxe private single room
] as const;

const PRIVATE_ROOM_IMAGE_IDS = [
  'property-1',  // Deluxe furnished single room
  'property-7',  // Modern student studio room
  'property-11', // Sunlit balcony room
  'property-2',  // Cozy boutique private room
  'property-6',  // Clean AC room with desk
  'property-12', // Classic heritage private room
] as const;

const ALL_DISTINCT_ROOM_IDS = [
  'property-1',
  'property-5',
  'property-6',
  'property-7',
  'property-10',
  'property-11',
  'property-12',
  'property-8',
  'property-2',
  'property-9',
  'property-3',
  'property-4',
] as const;

function pickPreferredImageId(prop: Property, typeCounter: number, lastPrimary: string | null): string {
  const title = prop.title.toLowerCase();

  // First 12 properties get a guaranteed 1-to-1 unique spread across all 12 distinct room photos
  const candidates: string[] = [];

  if (prop.type === 'Hotel') {
    if (/heritage|old kolkata|charm/.test(title)) candidates.push('property-12');
    if (/business|new town|serviced|airport/.test(title)) candidates.push('property-5');
    if (/view|pool|eco|balcony/.test(title)) candidates.push('property-11');
    if (/5-star|luxury|victoria/.test(title)) candidates.push('property-8');
    if (/boutique|cozy|park street/.test(title)) candidates.push('property-2');
    if (/student|guest|transit|hostel/.test(title)) candidates.push('property-4');
    for (let i = 0; i < HOTEL_ROOM_IMAGE_IDS.length; i++) {
      candidates.push(HOTEL_ROOM_IMAGE_IDS[(typeCounter + i) % HOTEL_ROOM_IMAGE_IDS.length]);
    }
  } else if (prop.type === 'PG') {
    if (prop.gender === 'Girls' || /girls/.test(title)) candidates.push('property-10');
    if (/hostel|dorm|basic|budget/.test(title)) candidates.push('property-9');
    if (/executive|it |luxury|modern|gym|medical/.test(title)) candidates.push('property-6');
    if (/twin|homemade|men|boys|presidency|ruby/.test(title)) candidates.push('property-3');
    for (let i = 0; i < PG_ROOM_IMAGE_IDS.length; i++) {
      candidates.push(PG_ROOM_IMAGE_IDS[(typeCounter + i) % PG_ROOM_IMAGE_IDS.length]);
    }
  } else {
    if (/studio|apartment|creative/.test(title)) candidates.push('property-7');
    if (/balcony|terrace|park view|lake/.test(title)) candidates.push('property-11');
    if (/heritage|north kolkata|artist|bengali/.test(title)) candidates.push('property-12');
    if (/shared|boys/.test(title)) candidates.push('property-6');
    for (let i = 0; i < PRIVATE_ROOM_IMAGE_IDS.length; i++) {
      candidates.push(PRIVATE_ROOM_IMAGE_IDS[(typeCounter + i) % PRIVATE_ROOM_IMAGE_IDS.length]);
    }
  }

  for (const id of candidates) {
    if (id !== lastPrimary) return id;
  }
  return ALL_DISTINCT_ROOM_IDS[typeCounter % ALL_DISTINCT_ROOM_IDS.length];
}

export const mockProperties: Property[] = (() => {
  // Assign photos in default homepage display order (closest to Kolkata Center first)
  // so every visible row & the entire first 12 cards show completely distinct room images.
  const orderedIndices = rawMockProperties
    .map((prop, index) => {
      const coords = resolvePropertyCoordinates(prop);
      const dist = coords
        ? calculateDistanceKm(KOLKATA_CENTER.lat, KOLKATA_CENTER.lng, coords.lat, coords.lng)
        : Number.POSITIVE_INFINITY;
      return { index, dist };
    })
    .sort((a, b) => (Math.abs(a.dist - b.dist) > 0.05 ? a.dist - b.dist : a.index - b.index))
    .map((item) => item.index);

  const typeCounters: Record<string, number> = { Hotel: 0, PG: 0, Room: 0 };
  const recentWindow: string[] = [];
  const assigned: Property[] = new Array(rawMockProperties.length);

  orderedIndices.forEach((rawIdx, displayPos) => {
    const prop = rawMockProperties[rawIdx];
    const pool =
      prop.type === 'Hotel'
        ? HOTEL_ROOM_IMAGE_IDS
        : prop.type === 'PG'
        ? PG_ROOM_IMAGE_IDS
        : PRIVATE_ROOM_IMAGE_IDS;

    const typeCount = typeCounters[prop.type] ?? 0;
    typeCounters[prop.type] = typeCount + 1;

    const preferred = pickPreferredImageId(prop, typeCount, recentWindow[recentWindow.length - 1] ?? null);
    let primary: string;

    if (displayPos < ALL_DISTINCT_ROOM_IDS.length) {
      // Guarantee first 12 cards displayed on the home page use 12 completely unique photos
      if (!recentWindow.includes(preferred)) {
        primary = preferred;
      } else {
        const unusedFromPool = pool.find((id) => !recentWindow.includes(id));
        const unusedGlobal = ALL_DISTINCT_ROOM_IDS.find((id) => !recentWindow.includes(id));
        primary = unusedFromPool || unusedGlobal || preferred;
      }
    } else {
      // Avoid repeats within a 6-card window (2 full rows in a 3-column grid)
      const lastSix = recentWindow.slice(-6);
      if (!lastSix.includes(preferred)) {
        primary = preferred;
      } else {
        primary =
          pool.find((id) => !lastSix.includes(id)) ||
          ALL_DISTINCT_ROOM_IDS.find((id) => !lastSix.includes(id)) ||
          preferred;
      }
    }

    recentWindow.push(primary);

    const secondary =
      pool.find((id) => id !== primary && id !== recentWindow[recentWindow.length - 2]) ||
      pool.find((id) => id !== primary) ||
      ALL_DISTINCT_ROOM_IDS[(displayPos + 3) % ALL_DISTINCT_ROOM_IDS.length];

    assigned[rawIdx] = {
      ...prop,
      images: [primary, secondary],
      ...(prop.rooms
        ? {
            rooms: prop.rooms.map((room, rIdx) => {
              const roomImg = pool[(typeCount + rIdx + 1) % pool.length];
              return {
                ...room,
                image: roomImg === primary ? secondary : roomImg,
              };
            }),
          }
        : {}),
    };
  });

  return assigned;
})();


export const mockLandlords: { [key: string]: UserProfile } = {
    'mock-landlord-1': {
        uid: 'mock-landlord-1',
        name: 'A. K. Sen',
        email: 'ak.sen@example.com',
        role: 'landlord',
    },
    'mock-landlord-2': {
        uid: 'mock-landlord-2',
        name: 'S. Banerjee',
        email: 's.banerjee@example.com',
        role: 'landlord',
    },
    'mock-landlord-3': {
        uid: 'mock-landlord-3',
        name: 'R. Ghosh',
        email: 'r.ghosh@example.com',
        role: 'landlord',
    }
}
