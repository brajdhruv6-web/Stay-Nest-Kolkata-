
'use client';
import type { Timestamp } from 'firebase/firestore';

export type PropertyType = 'Room' | 'Hotel' | 'PG';

export type Room = {
  id: string; // e.g. "101", "A-2"
  type: string; // e.g. "Single", "Double AC"
  price: number;
  amenities: string[];
  image?: string;
};

export type PropertyAvailabilityStatus = 'available' | 'limited' | 'booked';

export type Property = {
  id: string;
  title: string;
  type: PropertyType;
  location: string;
  price: number;
  amenities: string[];
  description: string;
  images: string[];
  landlordId: string;
  landlordUsername?: string;
  landlordEmail?: string;
  landlordPhone?: string;
  availableFrom: Timestamp | Date | string;
  verified?: boolean;
  createdAt?: Timestamp;
  rating?: number;
  gender?: 'Boys' | 'Girls' | 'Co-ed';
  rooms?: Room[];
  isAppChoice?: boolean;
  isSponsored?: boolean;
  lat?: number;
  lng?: number;
  availabilityStatus?: PropertyAvailabilityStatus;
  bookedCount?: number;
  preBookedCount?: number;
  bookedRoomIds?: string[];
};

export type Developer = {
  id: string;
  username: string;
}

export type Landlord = {
  id: string;
  username: string;
}

export type DeveloperActivityLog = {
    id: string;
    username: string;
    timestamp: Timestamp;
}

export type LandlordActivityLog = {
    id: string;
    username: string;
    timestamp: Timestamp;
}

export type UserActivityLog = {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  timestamp: Timestamp;
}

export type SubscriptionPlanName = 'Daily Pass' | '3 Days' | '1 Week Plan' | 'Book Now Pass';

export type UserProfile = {
  uid: string;
  email: string;
  name: string;
  phoneNumber?: string;
  role: 'student' | 'landlord' | 'developer';
  subscriptionPlan?: SubscriptionPlanName;
  subscriptionExpires?: Timestamp;
  bookNowExpires?: Timestamp;
  status?: 'active' | 'deleted' | 'frozen';
  frozenUntil?: Timestamp;
  deletedUntil?: Timestamp;
  isTrusted?: boolean;
  trustedExpires?: Timestamp;
  isTester?: boolean;
  testerAccessExpires?: Timestamp;
  wishlist?: string[];
  lastCheckedMessages?: Timestamp;
  lastAppVersion?: string;
  freeWeekClaimedAt?: Timestamp;
  securityQuestion?: string;
};

export type SubscriptionKey = {
  id: string;
  key: string;
  planName: SubscriptionPlanName;
  createdAt: Timestamp;
  expiresAt: Timestamp;
  status: 'active' | 'used' | 'expired';
  usedByUid?: string;
  usedByName?: string;
};

export type AgentVisitRequest = {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  userPhoneNumber: string;
  propertyId: string;
  propertyTitle: string;
  propertyLocation: string;
  landlordId: string;
  requestTimestamp: Timestamp;
  status: 'pending' | 'contacted' | 'completed' | 'cancelled';
  selectedRoom?: {
    id: string;
    type: string;
  };
};

export type PropertyBooking = {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  userPhoneNumber: string;
  propertyId: string;
  propertyTitle: string;
  propertyLocation: string;
  propertyPrice: number;
  landlordId: string;
  checkInDate: string;
  notes?: string;
  selectedRoom?: {
    id: string;
    type: string;
    price: number;
  };
  bookingType?: 'book_now' | 'pre_book';
  status: 'confirmed' | 'pending' | 'pre_booked' | 'cancelled';
  createdAt: Timestamp;
};

export type AppBranding = {
  ceoNames: string;
  updatedAt?: Timestamp;
  updatedBy?: string;
};

export type AppPackageAttachment = {
  packageId: string;
  fileName: string;
  sizeBytes: number;
  chunkCount: number;
  mimeType: string;
  uploadedAt?: string;
};

export type AppReleaseConfig = {
  latestVersion: string;
  minSupportedVersion: string;
  forceUpdate: boolean;
  releaseNotes: string;
  androidDownloadText: string;
  androidDownloadUrl: string;
  androidApk?: AppPackageAttachment | null;
  iosDownloadText: string;
  iosDownloadUrl: string;
  iosIpa?: AppPackageAttachment | null;
  shareButtonText: string;
  shareUrl: string;
  shareMessage: string;
  updateModalTitle: string;
  updateButtonText: string;
  updateButtonUrl: string;
  updateApk?: AppPackageAttachment | null;
  updatedAt?: Timestamp;
  updatedBy?: string;
};

export type Notification = {
  id: string;
  title: string;
  message: string;
  timestamp: Date;
  isRead: boolean;
  link?: string;
};

export type Announcement = {
  id: string;
  title: string;
  message: string;
  createdAt?: Timestamp;
  createdBy?: string;
};

export type PaymentScannerConfig = {
  scannerImageDataUrl: string;
  upiId?: string;
  merchantName?: string;
  instructions?: string;
  updatedAt?: Timestamp;
  updatedBy?: string;
};

export type SubscriptionPurchaseStatus = 'pending' | 'fulfilled';

export type SubscriptionPurchaseRequest = {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  planName: SubscriptionPlanName;
  amountInr: number;
  durationDays: number;
  receiptImageDataUrl: string;
  transactionNote?: string;
  status: SubscriptionPurchaseStatus;
  generatedKey?: string | null;
  keySentToAccount?: boolean;
  keySentToEmail?: boolean;
  activatedDirectly?: boolean;
  processedBy?: string | null;
  processedAt?: Timestamp | null;
  createdAt?: Timestamp;
};

