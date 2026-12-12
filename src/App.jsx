import React, { useState, useEffect, useMemo } from 'react';
import Header from './components/Header';
import Hero from './components/Hero';
import CategoryStrip from './components/CategoryStrip';
import OffersBanner from './components/OffersBanner';
import ProductCard from './components/ProductCard';
import ProductGrid from './components/ProductGrid';
import ProductDetailModal from './components/ProductDetailModal';
import CartDrawer from './components/CartDrawer';
import AuthModal from './components/AuthModal';
import CheckoutModal from './components/CheckoutModal';
import QuickViewModal from './components/QuickViewModal';
import AdminDashboard from './components/AdminDashboard';
import ConfettiEffect from './components/ConfettiEffect';
import InfoPage from './components/InfoPage';
import ReelCard from './components/ReelCard';
import { products as initialProducts } from './data/products';
import { CheckCircle2, Calendar, Truck, ArrowLeft, Heart, ShoppingBag, Sparkles, Scissors, X, Film, Star, ChevronLeft, ChevronRight } from 'lucide-react';
import { supabase, supabaseMedia } from './supabaseClient';
import { 
  sendOrderConfirmationEmail, 
  sendOrderShippedEmail, 
  sendOrderDeliveredEmail, 
  sendOrderCancelledEmail, 
  sendStitchingProgressEmail 
} from './utils/resendEmail';
import { evaluateCartPromo, findPromo } from './utils/promo';
import { isPaidOnline } from './utils/orders';
import { DEFAULT_FOOTER_PAGES } from './utils/footerPagesData';
import SmartImg from './components/SmartImg';
import './App.css';

const normalizeProductSizes = (rawSizes) => {
  if (Array.isArray(rawSizes)) {
    return rawSizes.map(s => (s !== null && s !== undefined ? String(s).trim() : '')).filter(Boolean);
  }
  if (typeof rawSizes === 'string') {
    try {
      const parsed = JSON.parse(rawSizes);
      if (Array.isArray(parsed)) {
        return parsed.map(s => (s !== null && s !== undefined ? String(s).trim() : '')).filter(Boolean);
      }
    } catch (e) {}
    return rawSizes.split(',').map(s => s.trim()).filter(Boolean);
  }
  return ['XS', 'S', 'M', 'L', 'XL', 'XXL'];
};

// Database column mapping helpers
const mapDbProductToClient = (dbProd) => {
  const hNewArrival = dbProd.highlights?.newArrival;
  const isNewArrival = dbProd.new_arrival !== undefined 
    ? Boolean(dbProd.new_arrival) 
    : (hNewArrival !== undefined ? Boolean(hNewArrival) : Boolean(dbProd.newArrival));

  const numPrice = Number(dbProd.price || 0);
  const rawOrigPrice = dbProd.originalPrice || dbProd.original_price || dbProd.highlights?.originalPrice;
  const validOrigPrice = (rawOrigPrice && Number(rawOrigPrice) > numPrice) ? Number(rawOrigPrice) : null;

  let normCategory = dbProd.category || 'Long Kurti';
  if (normCategory.toLowerCase().trim() === 'kurti' || normCategory.toLowerCase().trim() === 'kurtas') {
    normCategory = 'Long Kurti';
  }

  let parsedVariants = dbProd.variants;
  if (typeof parsedVariants === 'string') {
    try {
      parsedVariants = JSON.parse(parsedVariants);
    } catch (e) {
      parsedVariants = {};
    }
  }
  if (!parsedVariants || typeof parsedVariants !== 'object') {
    parsedVariants = {};
  }

  const rawSizeQuantities = (parsedVariants.sizeQuantities && typeof parsedVariants.sizeQuantities === 'object')
    ? parsedVariants.sizeQuantities
    : (dbProd.sizeQuantities && typeof dbProd.sizeQuantities === 'object' ? dbProd.sizeQuantities : {});

  const safeVariants = {
    colors: Array.isArray(parsedVariants.colors) ? parsedVariants.colors : [],
    sizes: normalizeProductSizes(parsedVariants.sizes),
    sizeQuantities: rawSizeQuantities,
    showOutOfStock: parsedVariants.showOutOfStock !== undefined ? Boolean(parsedVariants.showOutOfStock) : (dbProd.show_out_of_stock !== undefined ? Boolean(dbProd.show_out_of_stock) : false),
    isOutOfStock: parsedVariants.isOutOfStock !== undefined ? Boolean(parsedVariants.isOutOfStock) : (dbProd.is_out_of_stock !== undefined ? Boolean(dbProd.is_out_of_stock) : false),
    sizeGuideImage: parsedVariants.sizeGuideImage || parsedVariants.size_guide_image || dbProd.sizeGuideImage || dbProd.size_guide_image || ''
  };

  const showKeyHighlights = dbProd.show_key_highlights !== undefined
    ? Boolean(dbProd.show_key_highlights)
    : (dbProd.highlights?.enabled !== undefined ? Boolean(dbProd.highlights.enabled) : (dbProd.showKeyHighlights !== undefined ? Boolean(dbProd.showKeyHighlights) : true));

  return {
    id: dbProd.id,
    title: dbProd.title,
    category: normCategory,
    price: numPrice,
    originalPrice: validOrigPrice,
    rating: Number(dbProd.rating || 5.0),
    reviewsCount: Number(dbProd.reviews_count || 0),
    description: dbProd.description,
    details: dbProd.details || [],
    images: dbProd.images,
    variants: safeVariants,
    sizeGuideImage: safeVariants.sizeGuideImage,
    sizeQuantities: rawSizeQuantities,
    showOutOfStock: safeVariants.showOutOfStock,
    isOutOfStock: safeVariants.isOutOfStock,
    showKeyHighlights,
    customizable: dbProd.customizable,
    bestSeller: Boolean(dbProd.best_seller),
    newArrival: isNewArrival,
    occasion: dbProd.occasion || 'Daily Elegance',
    highlights: {
      ...(dbProd.highlights || {}),
      enabled: showKeyHighlights,
      originalPrice: validOrigPrice
    }
  };
};

export const isProductOutOfStock = (prod) => {
  if (!prod) return false;
  if (prod.isOutOfStock) return true;
  const sizes = Array.isArray(prod.variants?.sizes) ? prod.variants.sizes : [];
  const sizeQuantities = prod.variants?.sizeQuantities || prod.sizeQuantities;
  if (sizeQuantities && typeof sizeQuantities === 'object' && sizes.length > 0) {
    const hasAnyInStock = sizes.some(s => {
      const q = sizeQuantities[s];
      return q === undefined || Number(q) > 0;
    });
    return !hasAnyInStock;
  }
  return false;
};

export const isProductVisibleToCustomer = (prod) => {
  if (!prod) return false;
  const outOfStock = isProductOutOfStock(prod);
  if (!outOfStock) return true;
  // If product is out of stock:
  // "there should be check box for each product for Out of Stock, if it is checked out of stock shows to customer if not product got removed to user view"
  return Boolean(prod.showOutOfStock);
};

const mapClientProductToDb = (clientProd) => {
  const numPrice = Number(clientProd.price || 0);
  const rawOrigPrice = clientProd.originalPrice || clientProd.highlights?.originalPrice;
  const validOrigPrice = (rawOrigPrice && Number(rawOrigPrice) > numPrice) ? Number(rawOrigPrice) : null;

  const sizeQuantities = clientProd.sizeQuantities || clientProd.variants?.sizeQuantities || {};
  const showOutOfStock = Boolean(clientProd.showOutOfStock !== undefined ? clientProd.showOutOfStock : clientProd.variants?.showOutOfStock);
  const isOutOfStock = Boolean(clientProd.isOutOfStock !== undefined ? clientProd.isOutOfStock : clientProd.variants?.isOutOfStock);
  const showKeyHighlights = clientProd.showKeyHighlights !== undefined 
    ? Boolean(clientProd.showKeyHighlights) 
    : (clientProd.highlights?.enabled !== undefined ? Boolean(clientProd.highlights.enabled) : true);

  const safeVariants = {
    ...(clientProd.variants || {}),
    sizeQuantities,
    showOutOfStock,
    isOutOfStock,
    sizeGuideImage: clientProd.sizeGuideImage || clientProd.variants?.sizeGuideImage || ''
  };

  const safeHighlights = {
    ...(clientProd.highlights || {}),
    enabled: showKeyHighlights,
    originalPrice: validOrigPrice,
    newArrival: Boolean(clientProd.newArrival)
  };

  return {
    id: clientProd.id,
    title: clientProd.title,
    category: clientProd.category,
    price: numPrice,
    original_price: validOrigPrice,
    rating: clientProd.rating || 5.0,
    reviews_count: clientProd.reviewsCount || 0,
    description: clientProd.description,
    details: clientProd.details || [],
    images: clientProd.images,
    variants: safeVariants,
    customizable: clientProd.customizable,
    best_seller: Boolean(clientProd.bestSeller),
    new_arrival: Boolean(clientProd.newArrival),
    occasion: clientProd.occasion || 'Daily Elegance',
    highlights: safeHighlights
  };
};

const isValidUuid = (str) => {
  if (!str) return false;
  const regex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  return regex.test(str);
};

const mapDbReelToClient = (dbReel) => {
  return {
    id: dbReel.id,
    title: dbReel.title,
    videoUrl: dbReel.video_url,
    productId: dbReel.product_id || '',
    productTitle: dbReel.product_title || '',
    productPrice: Number(dbReel.product_price || 0),
    productImage: dbReel.product_image || ''
  };
};

const mapClientReelToDb = (clientReel) => {
  return {
    id: clientReel.id,
    title: clientReel.title,
    video_url: clientReel.videoUrl,
    product_id: (clientReel.productId && clientReel.productId !== 'none' && String(clientReel.productId).trim() !== '') ? clientReel.productId : null,
    product_title: clientReel.productTitle || '',
    product_price: clientReel.productPrice || 0,
    product_image: clientReel.productImage || ''
  };
};

const mapDbPromoToClient = (dbPromo) => {
  let description = dbPromo.description || '';
  let applicableType = 'all';
  let applicableCategories = [];
  let applicableProducts = [];

  if (description.includes('__TARGET__')) {
    const parts = description.split('__TARGET__');
    description = parts[0];
    try {
      const meta = JSON.parse(parts[1]);
      applicableType = meta.applicableType || 'all';
      applicableCategories = meta.applicableCategories || [];
      applicableProducts = meta.applicableProducts || [];
    } catch (e) {}
  } else if (dbPromo.applicable_type) {
    applicableType = dbPromo.applicable_type;
    applicableCategories = dbPromo.applicable_categories || [];
    applicableProducts = dbPromo.applicable_products || [];
  }

  return {
    code: dbPromo.code,
    type: dbPromo.type,
    value: Number(dbPromo.value),
    minPurchase: Number(dbPromo.min_purchase || 0),
    description: description,
    applicableType,
    applicableCategories,
    applicableProducts
  };
};

const mapClientPromoToDb = (clientPromo) => {
  let rawDesc = clientPromo.description || '';
  if (clientPromo.applicableType && clientPromo.applicableType !== 'all') {
    const meta = {
      applicableType: clientPromo.applicableType,
      applicableCategories: clientPromo.applicableCategories || [],
      applicableProducts: clientPromo.applicableProducts || []
    };
    rawDesc = `${rawDesc}__TARGET__${JSON.stringify(meta)}`;
  }

  return {
    code: clientPromo.code,
    type: clientPromo.type,
    value: clientPromo.value,
    min_purchase: clientPromo.minPurchase || 0,
    description: rawDesc
  };
};

const mapDbOrderToClient = (dbOrder) => {
  let parsedItems = dbOrder.items;
  if (typeof parsedItems === 'string') {
    try { parsedItems = JSON.parse(parsedItems); } catch (e) {}
  }
  let parsedShipping = dbOrder.shipping_details;
  if (typeof parsedShipping === 'string') {
    try { parsedShipping = JSON.parse(parsedShipping); } catch (e) {}
  }

  return {
    id: dbOrder.id,
    user_id: dbOrder.user_id,
    userId: dbOrder.user_id,
    items: Array.isArray(parsedItems) ? parsedItems : [],
    shippingDetails: parsedShipping || {},
    subtotal: Number(dbOrder.subtotal || 0),
    discount: Number(dbOrder.discount || 0),
    shipping: Number(dbOrder.shipping || 0),
    shippingFee: Number(dbOrder.shipping || 0),
    total: Number(dbOrder.total || 0),
    paymentId: dbOrder.payment_id || '',
    status: dbOrder.status || 'Pending Shipment',
    trackingNumber: dbOrder.tracking_number || '',
    notes: dbOrder.notes || '',
    timestamp: dbOrder.timestamp || new Date().toISOString()
  };
};

const mapClientOrderToDb = (clientOrder) => {
  return {
    id: clientOrder.id,
    user_id: (clientOrder.userId && isValidUuid(clientOrder.userId)) ? clientOrder.userId : ((clientOrder.user_id && isValidUuid(clientOrder.user_id)) ? clientOrder.user_id : null),
    items: clientOrder.items || [],
    shipping_details: clientOrder.shippingDetails || {},
    subtotal: Number(clientOrder.subtotal || 0),
    discount: Number(clientOrder.discount || 0),
    shipping: Number(clientOrder.shipping !== undefined ? clientOrder.shipping : (clientOrder.shippingFee !== undefined ? clientOrder.shippingFee : 0)),
    total: Number(clientOrder.total || 0),
    status: clientOrder.status || 'Placed',
    payment_id: clientOrder.paymentId || clientOrder.payment_id || '',
    tracking_number: clientOrder.trackingNumber || clientOrder.tracking_number || '',
    notes: clientOrder.notes || '',
    timestamp: clientOrder.timestamp || new Date().toISOString()
  };
};

// Helper to read initial routing state from URL query parameters (e.g. ?product=123, ?page=shop, ?category=Kids, ?q=search, etc.)
const getInitialUrlState = () => {
  try {
    const params = new URLSearchParams(window.location.search);
    const prodId = params.get('product');
    const pageParam = params.get('page');
    const tabParam = params.get('tab') || 'about-us';
    const categoryParam = params.get('category') || '';
    const searchParam = params.get('q') || '';
    const validPages = ['home', 'shop', 'favorites', 'admin', 'info'];
    return {
      productId: prodId,
      page: validPages.includes(pageParam) ? pageParam : 'home',
      tab: tabParam,
      category: categoryParam,
      search: searchParam
    };
  } catch (e) {
    return { productId: null, page: 'home', tab: 'about-us', category: '', search: '' };
  }
};
const initialUrlState = getInitialUrlState();

// The settings table stores text, so on/off switches come back as "true"/"false"
const BOOLEAN_SETTINGS = ['newsletterEnabled', 'headerBannerEnabled'];
const normalizeSettings = (settings) => {
  const result = { ...settings };
  BOOLEAN_SETTINGS.forEach(key => {
    if (typeof result[key] === 'string') result[key] = result[key].trim().toLowerCase() !== 'false';
  });
  return result;
};

const SAVE_ORDER_ATTEMPTS = 3;

export default function App() {
  // Navigation & Page routing (persisted across refresh via URL)
  const [activePage, setActivePage] = useState(initialUrlState.page); 
  const [searchQuery, setSearchQuery] = useState(initialUrlState.search);
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState(initialUrlState.category);
  const [preselectedSize, setPreselectedSize] = useState(null);
  const [shopVisit, setShopVisit] = useState(0); // changes on each shop link click, so the grid starts with fresh filters
  const [infoPageTab, setInfoPageTab] = useState(initialUrlState.tab);
  const [urlProductId, setUrlProductId] = useState(initialUrlState.productId);
  const [boutiqueSettings, setBoutiqueSettings] = useState(() => {
    const cached = localStorage.getItem('im_settings');
    const defaults = {
      description: 'High-end Indian traditional wear and bespoke custom-tailored apparel for special celebrations and elegant daily comfort.',
      email: 'care@inibymaya.com',
      phone: '+91 98765 43210',
      address: '14, Ground Floor, Linen Road, Jubilee Hills, Hyderabad - 500033',
      hours: 'Mon - Sat: 10:00 AM - 07:00 PM IST',
      standardShippingPrice: 99,
      freeShippingThreshold: 1500,
      adultSizes: JSON.stringify(['XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL', 'Free Size']),
      kidsSizes: JSON.stringify(['0-6M', '6-12M', '1-2Y', '2-3Y', '3-4Y', '4-5Y', '5-6Y', '6-7Y', '7-8Y', '8-9Y', '9-10Y', '10-12Y', '12-14Y']),
      newsletterTitle: 'Subscribe and Get 10% OFF',
      newsletterSubtitle: 'No Spam, No Drama – Just Good Clothes',
      newsletterDiscount: 10,
      newsletterPromoCode: 'WELCOME10',
      newsletterEnabled: true,
      categories: JSON.stringify([
        { name: 'Short kurti', image: 'https://images.unsplash.com/photo-1610030469983-98e550d6193c?q=80&w=200&auto=format&fit=crop', filter: 'Short kurti' },
        { name: 'Long Kurti', image: 'https://images.unsplash.com/photo-1583391733956-3750e0ff4e8b?q=80&w=200&auto=format&fit=crop', filter: 'Long Kurti' },
        { name: 'Crop top', image: 'https://images.unsplash.com/photo-1490481651871-ab68de25d43d?q=80&w=200&auto=format&fit=crop', filter: 'Crop top' },
        { name: 'Co-ord Sets', image: 'https://images.unsplash.com/photo-1595777457583-95e059d581b8?q=80&w=200&auto=format&fit=crop', filter: 'Co-ord Sets' },
        { name: 'Anarkali Suits', image: 'https://images.unsplash.com/photo-1609357518652-6cf0416f0cbe?q=80&w=200&auto=format&fit=crop', filter: 'Anarkali Suits' },
        { name: 'Custom Tailoring', image: 'https://images.unsplash.com/photo-1558618666-fcd25c85cd64?q=80&w=200&auto=format&fit=crop', filter: 'Custom Tailoring' }
      ]),
      occasions: JSON.stringify([
        { name: 'Festive Couture', image: 'https://images.unsplash.com/photo-1583391733956-3750e0ff4e8b?q=80&w=800', filter: 'Festive Couture' },
        { name: 'Daily Elegance', image: 'https://images.unsplash.com/photo-1609357518652-6cf0416f0cbe?q=80&w=800', filter: 'Daily Elegance' },
        { name: 'Formal Grace', image: 'https://images.unsplash.com/photo-1610030469983-98e550d6193c?q=80&w=800', filter: 'Formal Grace' },
        { name: 'Celebrations', image: 'https://images.unsplash.com/photo-1595777457583-95e059d581b8?q=80&w=800', filter: 'Celebrations' }
      ]),
      offerBanners: JSON.stringify([
        {
          id: 'default-offer-1',
          image: 'https://images.unsplash.com/photo-1610030469983-98e550d6193c?auto=format&fit=crop&q=80&w=1600',
          mobileImage: 'https://images.unsplash.com/photo-1610030469983-98e550d6193c?auto=format&fit=crop&q=80&w=800',
          title: 'Special Festive Couture Offer'
        }
      ]),
      footerPages: JSON.stringify(DEFAULT_FOOTER_PAGES)
    };
    return cached ? normalizeSettings({ ...defaults, ...JSON.parse(cached) }) : defaults;
  });
  // False until real settings are known, so switched-off banners never flash up on a first visit
  const [settingsReady, setSettingsReady] = useState(() => Boolean(localStorage.getItem('im_settings')));

  const handleScrollReels = (direction) => {
    const container = document.querySelector('.reels-carousel-container');
    if (container) {
      const scrollAmount = 320;
      if (direction === 'left') {
        container.scrollBy({ left: -scrollAmount, behavior: 'smooth' });
      } else {
        container.scrollBy({ left: scrollAmount, behavior: 'smooth' });
      }
    }
  };

  const handleScrollTestimonials = (direction) => {
    const container = document.querySelector('.testimonials-carousel-container');
    if (container) {
      const scrollAmount = 300;
      if (direction === 'left') {
        container.scrollBy({ left: -scrollAmount, behavior: 'smooth' });
      } else {
        container.scrollBy({ left: scrollAmount, behavior: 'smooth' });
      }
    }
  };

  const handleScrollProducts = (carouselId, direction) => {
    const container = document.getElementById(carouselId);
    if (container) {
      const card = container.querySelector('.homepage-product-slide');
      const scrollAmount = card ? (card.offsetWidth + 24) * 2 : 400;
      if (direction === 'left') {
        container.scrollBy({ left: -scrollAmount, behavior: 'smooth' });
      } else {
        container.scrollBy({ left: scrollAmount, behavior: 'smooth' });
      }
    }
  };

  // Catalog State (100% Direct Database Synchronized)
  const [productsList, setProductsList] = useState([]);

  // Filtered catalog visible to customers based on Out of Stock checkbox rule
  const customerProducts = useMemo(() => {
    return productsList.filter(isProductVisibleToCustomer);
  }, [productsList]);

  // Cart & Orders State
  const [cartItems, setCartItems] = useState(() => {
    const saved = localStorage.getItem('im_cart');
    return saved ? JSON.parse(saved) : [];
  });
  const [ordersList, setOrdersList] = useState(() => {
    const saved = localStorage.getItem('im_orders');
    let existing = [];
    if (saved) {
      try { existing = JSON.parse(saved); } catch (e) {}
    }
    return Array.isArray(existing) ? existing : [];
  });

  // Offers / Promos State
  const [promosList, setPromosList] = useState(() => {
    const saved = localStorage.getItem('im_promos');
    return saved ? JSON.parse(saved) : [
      { code: 'WELCOME10', type: 'percent', value: 10, minPurchase: 0, description: '10% off on all products' },
      { code: 'MAYA300', type: 'flat', value: 300, minPurchase: 1500, description: '₹300 off on orders above ₹1,500' }
    ];
  });

  // Dynamic Reels State (100% Direct Database Sync)
  const [reelsList, setReelsList] = useState(() => {
    const saved = localStorage.getItem('im_reels');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        // Purge old mock reels from local storage cache
        const clean = parsed.filter(r => r && r.id && !r.id.startsWith('reel-1') && !r.id.startsWith('reel-2') && !r.id.startsWith('reel-3') && r.id !== 'reel-1784668409811');
        if (clean.length > 0) return clean;
      } catch (e) {}
    }
    return [];
  });

  // Reels interactive autoplay & scroll states
  const [isAutoScrolling, setIsAutoScrolling] = useState(true);
  const [activeReelId, setActiveReelId] = useState(null);

  // Favorites State (stored in localStorage)
  const [favorites, setFavorites] = useState(() => {
    const saved = localStorage.getItem('im_favorites');
    return saved ? JSON.parse(saved) : [];
  });

  // Current session user (Supabase simulator)
  const [currentUser, setCurrentUser] = useState(() => {
    const saved = localStorage.getItem('im_user');
    return saved ? JSON.parse(saved) : null;
  });

  // Top Welcome Push Notification Toast
  const [authToast, setAuthToast] = useState(null);

  // Testimonials State (Loved by Lakhs of Women)
  const [testimonialsList, setTestimonialsList] = useState(() => {
    const saved = localStorage.getItem('im_testimonials');
    if (saved) return JSON.parse(saved);
    const defaults = [
      {
        id: 't-1',
        name: 'Gayathri Arvind',
        imageUrl: 'https://images.unsplash.com/photo-1610030469983-98e550d6193c?q=80&w=800',
        quote: 'I have many kurtas from you. Every piece is awesome. Am so happy to buy!',
        rating: 5,
        tag: 'HAY!'
      },
      {
        id: 't-2',
        name: 'Preethi',
        imageUrl: 'https://images.unsplash.com/photo-1583391733956-3750e0ff4e8b?q=80&w=800',
        quote: 'Absolutely loved this piece. The quality, fit, and detailing feel so luxury.',
        rating: 5,
        tag: 'HAY!'
      },
      {
        id: 't-3',
        name: 'Suchi Kailash',
        imageUrl: 'https://images.unsplash.com/photo-1609357518652-6cf0416f0cbe?q=80&w=800',
        quote: 'Great service! I needed this dress for my birthday and received it right on time.',
        rating: 5,
        tag: 'HAY!'
      },
      {
        id: 't-4',
        name: 'Aisha',
        imageUrl: 'https://images.unsplash.com/photo-1595777457583-95e059d581b8?q=80&w=800',
        quote: 'Beautiful fitting and rich colors. The custom tailoring has an extremely premium silhouette.',
        rating: 5,
        tag: 'HAY!'
      }
    ];
    localStorage.setItem('im_testimonials', JSON.stringify(defaults));
    return defaults;
  });

  // Modal Triggers & Newsletter Offer
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [isAuthOpen, setIsAuthOpen] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [quickViewProduct, setQuickViewProduct] = useState(null);
  const [checkoutSummary, setCheckoutSummary] = useState(null); 
  const [successOrder, setSuccessOrder] = useState(null); 
  const [unsavedOrderId, setUnsavedOrderId] = useState(null); // set when a placed order could not be stored
  const [isDbRlsActive, setIsDbRlsActive] = useState(false);
  const [showOfferModal, setShowOfferModal] = useState(false);
  const [subscriberContact, setSubscriberContact] = useState('');
  const [offerError, setOfferError] = useState('');
  const [offerSuccess, setOfferSuccess] = useState('');
  const [autoAppliedPromo, setAutoAppliedPromo] = useState(() => {
    const subscribed = localStorage.getItem('im_newsletter_subscribed') === 'true';
    const used = localStorage.getItem('im_newsletter_promo_used') === 'true';
    if (subscribed && !used) {
      return localStorage.getItem('im_newsletter_promo_code') || 'WELCOME10';
    }
    return '';
  });

  const isAdminPage = activePage === 'admin';
  const [adminAccess, setAdminAccess] = useState('checking'); // 'checking' | 'granted' | 'denied'
  const isAdmin = adminAccess === 'granted';

  // 1. Initial Supabase Fetch & Session Bindings (Optimized for Instant Storefront Settings Load)
  useEffect(() => {
    const loadSupabaseData = async () => {
      if (!supabase) {
        setSettingsReady(true);
        return;
      }

      // 1a. Load Settings IMMEDIATELY from primary Supabase client (Instant Safari & Chrome Storefront Sync)
      try {
        const { data: sData, error: sErr } = await supabase.from('settings').select('key, value');
        if (sData && Array.isArray(sData) && sData.length > 0) {
          const settingsObj = {};
          sData.forEach(item => {
            if (item.key && item.value !== undefined) {
              settingsObj[item.key] = item.value;
            }
          });
          setBoutiqueSettings(prev => {
            const updated = normalizeSettings({ ...prev, ...settingsObj });
            safeSetItem('im_settings', JSON.stringify(updated));
            return updated;
          });
        } else if (sErr) {
          console.warn('Primary settings fetch notice:', sErr.message);
        }
      } catch (err) {
        console.warn('Settings query exception:', err);
      }
      setSettingsReady(true);

      // 1b. Load products table immediately with top priority
      try {
        // Purge legacy local storage product caches to eliminate device drift
        try {
          localStorage.removeItem('im_catalog');
          localStorage.removeItem('im_catalog_v2');
        } catch (e) {}

        const { data: prodData } = await supabase
          .from('products')
          .select('*')
          .order('created_at', { ascending: false });

        if (prodData && Array.isArray(prodData) && prodData.length > 0) {
          const remoteProds = prodData.map(mapDbProductToClient);
          setProductsList(remoteProds);
        }
      } catch (err) {
        console.warn('Products query notice:', err);
      }

      // 1c. Load reels table independently (Top Priority for Customer Homepage)
      try {
        const { data: reelData } = await supabase
          .from('reels')
          .select('*')
          .order('created_at', { ascending: true });

        if (reelData && Array.isArray(reelData)) {
          const remoteReels = reelData.map(mapDbReelToClient);
          setReelsList(remoteReels);
          safeSetItem('im_reels', JSON.stringify(remoteReels));
        }
      } catch (err) {
        console.warn('Reels query notice:', err);
      }

      // 1d. Load promos table independently
      try {
        const { data: promoData } = await supabase.from('promos').select('*');
        if (promoData && Array.isArray(promoData)) setPromosList(promoData.map(mapDbPromoToClient));
      } catch (err) {}

      // 1e. Load testimonials table independently
      try {
        const { data: tData } = await supabase.from('testimonials').select('*').order('created_at', { ascending: true });
        if (tData && Array.isArray(tData)) {
          setTestimonialsList(tData.map(t => ({
            id: t.id,
            name: t.name,
            imageUrl: t.image_url,
            quote: t.quote,
            rating: t.rating,
            tag: t.tag
          })));
        }
      } catch (err) {}

    };

    loadSupabaseData();

    // Supabase Session Listener
    if (supabase) {
      const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
        // Supabase calls made inside this callback can deadlock, so run them just after it
        setTimeout(async () => {
        if (session && session.user) {
          // Find customer profile metadata
          let customerProfile = null;
          try {
            const { data: cData } = await supabase
              .from('customers')
              .select('id, name, email, phone')
              .eq('id', session.user.id)
              .maybeSingle();
            customerProfile = cData;
          } catch (err) {}

          const userName = customerProfile 
            ? customerProfile.name 
            : (session.user.user_metadata?.full_name || session.user.user_metadata?.name || session.user.email.split('@')[0]);

          setCurrentUser({
            id: session.user.id,
            email: session.user.email,
            name: userName
          });

          // Ensure customer record is registered in public.customers table
          try {
            await supabase.from('customers').upsert({
              id: session.user.id,
              email: session.user.email,
              name: userName
            }, { onConflict: 'id' });
          } catch (e) {}

          // Trigger Welcome Notification Toast for Google OIDC Sign-In
          if (event === 'SIGNED_IN' || event === 'INITIAL_SESSION') {
            setAuthToast(`Welcome back, ${userName}! ✨`);
            setTimeout(() => {
              setAuthToast(null);
            }, 3500);
          }
        } else if (event === 'SIGNED_OUT' || event === 'INITIAL_SESSION') {
          // No real session: forget any profile remembered by this browser
          setCurrentUser(null);
        }
        }, 0);
      });

      // Realtime Testimonials Subscription — keeps customer page in sync when admin adds/removes reviews
      const testimonialsChannel = supabase
        .channel('realtime:testimonials')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'testimonials' }, (payload) => {
          console.log('Realtime testimonial change detected:', payload);
          if (payload.eventType === 'INSERT') {
            const newT = {
              id: payload.new.id,
              name: payload.new.name,
              imageUrl: payload.new.image_url,
              quote: payload.new.quote,
              rating: payload.new.rating,
              tag: payload.new.tag
            };
            setTestimonialsList(prev => {
              if (prev.some(t => t.id === newT.id)) return prev;
              return [...prev, newT];
            });
          } else if (payload.eventType === 'UPDATE') {
            const updatedT = {
              id: payload.new.id,
              name: payload.new.name,
              imageUrl: payload.new.image_url,
              quote: payload.new.quote,
              rating: payload.new.rating,
              tag: payload.new.tag
            };
            setTestimonialsList(prev => prev.map(t => t.id === updatedT.id ? updatedT : t));
          } else if (payload.eventType === 'DELETE') {
            setTestimonialsList(prev => prev.filter(t => t.id !== payload.old.id));
          }
        })
        .subscribe();

      // Realtime Products Subscription — keeps user console in sync when admin adds/edits/deletes products
      const productsChannel = supabase
        .channel('realtime:products')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'products' }, (payload) => {
          console.log('Realtime product change detected:', payload);
          if (payload.eventType === 'INSERT') {
            const newProd = mapDbProductToClient(payload.new);
            setProductsList(prev => {
              if (prev.some(p => p.id === newProd.id)) return prev;
              return [newProd, ...prev];
            });
          } else if (payload.eventType === 'UPDATE') {
            const updatedProd = mapDbProductToClient(payload.new);
            setProductsList(prev => prev.map(p => p.id === updatedProd.id ? updatedProd : p));
          } else if (payload.eventType === 'DELETE') {
            setProductsList(prev => prev.filter(p => p.id !== payload.old.id));
          }
        })
        .subscribe();

      // Realtime Reels Subscription — keeps admin panel & customer console in sync when reels are published or removed
      const reelsChannel = supabase
        .channel('realtime:reels')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'reels' }, (payload) => {
          console.log('Realtime reel change detected:', payload);
          if (payload.eventType === 'INSERT') {
            const newReel = mapDbReelToClient(payload.new);
            setReelsList(prev => {
              if (prev.some(r => r.id === newReel.id)) return prev;
              return [...prev, newReel];
            });
          } else if (payload.eventType === 'UPDATE') {
            const updatedReel = mapDbReelToClient(payload.new);
            setReelsList(prev => prev.map(r => r.id === updatedReel.id ? updatedReel : r));
          } else if (payload.eventType === 'DELETE') {
            setReelsList(prev => prev.filter(r => r.id !== payload.old.id));
          }
        })
        .subscribe();

      return () => {
        subscription?.unsubscribe();
        supabase.removeChannel(testimonialsChannel);
        supabase.removeChannel(productsChannel);
        supabase.removeChannel(reelsChannel);
      };
    }
    // Load once for shoppers; refresh when entering or leaving the admin console
  }, [isAdminPage]);

  // Ask the database whether this account is an admin. The database enforces the
  // same rule on every read and write; this only decides what the page shows.
  const currentUserId = currentUser?.id;
  useEffect(() => {
    let stale = false;
    const check = async () => {
      if (!supabase || !currentUserId) {
        setAdminAccess('denied');
        return;
      }
      setAdminAccess('checking');
      const { data, error } = await supabase.rpc('is_admin');
      if (error) console.error('Admin check failed:', error.message);
      if (!stale) setAdminAccess(!error && data === true ? 'granted' : 'denied');
    };
    check();
    return () => { stale = true; };
  }, [currentUserId]);

  // Orders: admins see every order, customers only their own, visitors none
  useEffect(() => {
    if (!supabase || !currentUserId) {
      setOrdersList([]);
      return;
    }
    if (adminAccess === 'checking') return;

    let stale = false;
    const loadOrders = async () => {
      let query = supabase.from('orders').select('*').order('timestamp', { ascending: false });
      if (!isAdmin) query = query.eq('user_id', currentUserId);
      const { data, error } = await query;
      if (error) console.error('Loading orders failed:', error.message);
      else if (!stale) setOrdersList((data || []).map(mapDbOrderToClient));
    };
    loadOrders();

    const ordersChannel = supabase
      .channel('realtime:orders')
      .on('postgres_changes', {
        event: '*', schema: 'public', table: 'orders',
        ...(isAdmin ? {} : { filter: `user_id=eq.${currentUserId}` })
      }, (payload) => {
        if (payload.eventType === 'DELETE') {
          setOrdersList(prev => prev.filter(o => o.id !== payload.old.id));
          return;
        }
        const order = mapDbOrderToClient(payload.new);
        setOrdersList(prev => prev.some(o => o.id === order.id)
          ? prev.map(o => o.id === order.id ? order : o)
          : [order, ...prev]);
      })
      .subscribe();

    return () => {
      stale = true;
      supabase.removeChannel(ordersChannel);
    };
  }, [currentUserId, adminAccess, isAdmin, isAdminPage]);

  // Centralized Scroll-to-Top trigger upon view/tab/order/product transitions
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [activePage, infoPageTab, selectedProduct, successOrder]);

  // Restore selected product from URL query param if present upon catalog load
  useEffect(() => {
    if (urlProductId && productsList.length > 0 && !selectedProduct) {
      const found = productsList.find(p => String(p.id) === String(urlProductId));
      if (found) {
        setSelectedProduct(found);
      }
      // Only open the linked product once, otherwise it reopens every time it is closed
      setUrlProductId(null);
    }
  }, [urlProductId, productsList, selectedProduct]);

  // Synchronize route & product state to URL parameters (persists page, category, search, product across refresh)
  useEffect(() => {
    // Keep a shared product link in the address bar until its product has loaded
    if (urlProductId && !selectedProduct) return;
    try {
      const params = new URLSearchParams(window.location.search);
      if (selectedProduct) {
        params.set('product', selectedProduct.id);
        params.delete('page');
        params.delete('tab');
        params.delete('category');
        params.delete('q');
      } else {
        params.delete('product');
        if (activePage === 'home') {
          params.delete('page');
          params.delete('tab');
          params.delete('category');
          params.delete('q');
        } else {
          params.set('page', activePage);
          if (activePage === 'info') {
            params.set('tab', infoPageTab);
            params.delete('category');
            params.delete('q');
          } else {
            params.delete('tab');
            // Persist category filter and search query for shop/favorites pages
            if (selectedCategoryFilter) {
              params.set('category', selectedCategoryFilter);
            } else {
              params.delete('category');
            }
            if (searchQuery) {
              params.set('q', searchQuery);
            } else {
              params.delete('q');
            }
          }
        }
      }
      const newQuery = params.toString() ? `?${params.toString()}` : window.location.pathname;
      const currentQuery = window.location.search || window.location.pathname;
      if (newQuery !== currentQuery) {
        window.history.pushState(
          { activePage, infoPageTab, productId: selectedProduct?.id || null, category: selectedCategoryFilter, search: searchQuery },
          '',
          newQuery
        );
      }
    } catch (e) {}
  }, [selectedProduct, urlProductId, activePage, infoPageTab, selectedCategoryFilter, searchQuery]);

  // Browser back/forward button popstate handler
  useEffect(() => {
    const handlePopState = () => {
      try {
        const params = new URLSearchParams(window.location.search);
        const prodId = params.get('product');
        const pageParam = params.get('page');
        const tabParam = params.get('tab') || 'about-us';
        const categoryParam = params.get('category') || '';
        const searchParam = params.get('q') || '';
        if (prodId) {
          const found = productsList.find(p => String(p.id) === String(prodId));
          if (found) {
            setSelectedProduct(found);
          } else {
            setUrlProductId(prodId);
          }
        } else {
          setUrlProductId(null);
          setSelectedProduct(null);
          setActivePage(pageParam || 'home');
          if (tabParam) setInfoPageTab(tabParam);
          setSelectedCategoryFilter(categoryParam);
          setSearchQuery(searchParam);
        }
      } catch (e) {}
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [productsList]);

  // LocalStorage backups (for hybrid fallback operation)
  const safeSetItem = (key, value) => {
    try {
      localStorage.setItem(key, value);
    } catch (e) {
      // Quietly handle storage limits without console warnings
    }
  };

  useEffect(() => {
    // Strip large base64 image blobs from catalog before storing in localStorage to avoid quota crash,
    // while providing a valid fallback image URL so product cards are always displayed cleanly on user console.
    const fallbackUrl = 'https://images.unsplash.com/photo-1610030469983-98e550d6193c?q=80&w=800';
    const catalogForStorage = productsList.map(p => ({
      ...p,
      images: (p.images || []).map(img => (img && img.startsWith('data:')) ? fallbackUrl : (img || fallbackUrl))
    }));
    safeSetItem('im_catalog', JSON.stringify(catalogForStorage));
  }, [productsList]);

  useEffect(() => {
    // Strip base64 product images from cart items before storing
    const cartForStorage = cartItems.map(item => ({
      ...item,
      product: {
        ...item.product,
        images: (item.product?.images || []).map(img => (img && img.startsWith('data:')) ? '' : img)
      }
    }));
    safeSetItem('im_cart', JSON.stringify(cartForStorage));
  }, [cartItems]);

  useEffect(() => {
    safeSetItem('im_orders', JSON.stringify(ordersList));
  }, [ordersList]);

  useEffect(() => {
    safeSetItem('im_promos', JSON.stringify(promosList));
  }, [promosList]);

  useEffect(() => {
    // Strip large base64 video blobs and data URLs from reels before storing - videos can be 10MB+ encoded
    const reelsForStorage = reelsList.map(r => ({
      ...r,
      videoUrl: (r.videoUrl && r.videoUrl.startsWith('data:')) ? 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4' : r.videoUrl,
      videoFile: (r.videoFile && r.videoFile.startsWith('data:')) ? null : r.videoFile,
      thumbnailFile: (r.thumbnailFile && r.thumbnailFile.startsWith('data:')) ? null : r.thumbnailFile,
    }));
    safeSetItem('im_reels', JSON.stringify(reelsForStorage));
  }, [reelsList]);

  useEffect(() => {
    // Strip base64 testimonial avatar images before storing
    const testimonialsForStorage = testimonialsList.map(t => ({
      ...t,
      imageUrl: (t.imageUrl && t.imageUrl.startsWith('data:')) ? '' : t.imageUrl
    }));
    safeSetItem('im_testimonials', JSON.stringify(testimonialsForStorage));
  }, [testimonialsList]);

  useEffect(() => {
    if (currentUser) {
      safeSetItem('im_user', JSON.stringify(currentUser));
    } else {
      localStorage.removeItem('im_user');
    }
  }, [currentUser]);

  useEffect(() => {
    safeSetItem('im_settings', JSON.stringify(boutiqueSettings));
  }, [boutiqueSettings]);

  useEffect(() => {
    safeSetItem('im_favorites', JSON.stringify(favorites));
  }, [favorites]);

  // Offer popup triggers on page load once per user session/lifetime if not logged in
  useEffect(() => {
    const shown = localStorage.getItem('im_offer_modal_shown');
    const isEnabled = settingsReady && boutiqueSettings.newsletterEnabled !== false;
    if (!shown && !currentUser && isEnabled) {
      const timer = setTimeout(() => {
        if (!currentUser && boutiqueSettings.newsletterEnabled !== false) {
          setShowOfferModal(true);
        }
      }, 2500);
      return () => clearTimeout(timer);
    }
  }, [currentUser, settingsReady, boutiqueSettings.newsletterEnabled]);

  useEffect(() => {
    if (currentUser || boutiqueSettings.newsletterEnabled === false) {
      setShowOfferModal(false);
    }
  }, [currentUser, boutiqueSettings.newsletterEnabled]);

  // Autoscroll reels video carousel (Desktop only — disabled on mobile to prevent viewport height thrashing)
  useEffect(() => {
    const isMobile = typeof window !== 'undefined' && (window.innerWidth <= 768 || 'ontouchstart' in window);
    if (isMobile || reelsList.length <= 1 || !isAutoScrolling) return;

    const container = document.querySelector('.reels-carousel-container');
    if (!container) return;

    let intervalId;
    let isHovered = false;

    const startScrolling = () => {
      intervalId = setInterval(() => {
        if (isHovered) return;
        
        container.scrollLeft += 1;
        
        // Loop back to start if we scroll near the end
        if (container.scrollLeft >= container.scrollWidth - container.clientWidth - 1) {
          container.scrollLeft = 0;
        }
      }, 40);
    };

    const handleMouseEnter = () => { isHovered = true; };
    const handleMouseLeave = () => { isHovered = false; };

    container.addEventListener('mouseenter', handleMouseEnter);
    container.addEventListener('mouseleave', handleMouseLeave);
    
    startScrolling();

    return () => {
      clearInterval(intervalId);
      if (container) {
        container.removeEventListener('mouseenter', handleMouseEnter);
        container.removeEventListener('mouseleave', handleMouseLeave);
      }
    };
  }, [reelsList, isAutoScrolling]);

  // Phone / Email verification handler
  const handleSubscribeSubmit = (e) => {
    e.preventDefault();
    const contact = subscriberContact.trim();
    if (!contact) return;

    setOfferError('');
    setOfferSuccess('');

    const normalized = contact.toLowerCase();
    // Simple email regex validation
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(normalized)) {
      setOfferError('Please enter a valid email address.');
      return;
    }
    
    // Check order histories or active user logins to detect existing customers
    const isExisting = ordersList.some(order => 
      (order.shippingDetails.email || '').toLowerCase() === normalized
    ) || (currentUser && currentUser.email.toLowerCase() === normalized);

    if (isExisting) {
      setOfferError('You are already an existing patron! This offer is for new visitors only.');
      return;
    }

    // Generate coupon & Auto-apply to cart drawer
    const discountVal = Number(boutiqueSettings.newsletterDiscount !== undefined ? boutiqueSettings.newsletterDiscount : 10);
    const code = (boutiqueSettings.newsletterPromoCode || 'WELCOME10').trim().toUpperCase();
    
    if (!promosList.some(p => p.code === code)) {
      handleAddPromo({ 
        code, 
        type: 'percent', 
        value: discountVal, 
        minPurchase: 0, 
        description: `${discountVal}% off for subscribing` 
      });
    }
    
    setAutoAppliedPromo(code);
    setOfferSuccess(`Thank you! Your ${discountVal}% coupon ${code} is now auto-applied to your cart!`);
    localStorage.setItem('im_offer_modal_shown', 'true');
    localStorage.setItem('im_newsletter_subscribed', 'true');
    localStorage.setItem('im_newsletter_promo_code', code);
    localStorage.setItem('im_newsletter_promo_used', 'false');
  };

  // Auth simulators
  const handleLogin = (userObj) => {
    setCurrentUser(userObj);
    setIsAuthOpen(false);
    const userName = userObj.name || (userObj.email ? userObj.email.split('@')[0] : 'Valued Customer');
    setAuthToast(`Welcome back, ${userName}! ✨`);
    setTimeout(() => {
      setAuthToast(null);
    }, 3000);
  };
  const handleSignup = (userObj) => {
    setCurrentUser(userObj);
    setIsAuthOpen(false);
    const userName = userObj.name || (userObj.email ? userObj.email.split('@')[0] : 'Valued Customer');
    setAuthToast(`Hello, ${userName}! Welcome to Ini by Maya ✨`);
    setTimeout(() => {
      setAuthToast(null);
    }, 3000);
  };
  const handleLogout = async () => {
    if (supabase) {
      await supabase.auth.signOut();
    }
    setCurrentUser(null);
    setActivePage('home');
  };

  const handleOpenProfile = () => {
    setIsAuthOpen(true);
  };

  // Cart operations
  const handleAddToCart = (item) => {
    const itemTitle = item.product?.title || item.title || 'Couture item';
    setCartItems(prev => {
      const idx = prev.findIndex(i => 
        i.product.id === item.product.id && 
        i.size === item.size && 
        i.color === item.color
      );
      if (idx > -1) {
        const updated = [...prev];
        updated[idx].quantity += item.quantity;
        return updated;
      }
      return [...prev, item];
    });

    // Trigger luxury floating toast notification
    setAuthToast(`✨ ${itemTitle} added to your cart!`);
    setTimeout(() => {
      setAuthToast(null);
    }, 3000);
  };

  const handleToggleFavorite = (productId) => {
    setFavorites(prev => {
      if (prev.includes(productId)) {
        return prev.filter(id => id !== productId);
      } else {
        return [...prev, productId];
      }
    });
  };

  const handleUpdateQty = (idx, newQty) => {
    if (newQty < 1) return;
    setCartItems(prev => {
      const updated = [...prev];
      updated[idx].quantity = newQty;
      return updated;
    });
  };

  const handleRemoveCartItem = (idx) => {
    setCartItems(prev => prev.filter((_, i) => i !== idx));
  };

  const handleCheckoutTrigger = async (prices) => {
    setIsCartOpen(false);
    // Check the real session before taking payment: without one the order can't be stored
    const { data } = supabase ? await supabase.auth.getSession() : { data: null };
    if (!currentUser || !data?.session) {
      setCurrentUser(null);
      setIsAuthOpen(true);
      return;
    }
    setCheckoutSummary(prices);
  };

  const handleOrderSuccess = async (placedOrder) => {
    const orderData = { ...placedOrder, user_id: currentUser?.id, timestamp: placedOrder.timestamp || new Date().toISOString() };
    // 1. Immediately persist to local state & local storage
    setOrdersList(prev => {
      const updated = [orderData, ...(prev || []).filter(o => o && o.id !== orderData.id)];
      safeSetItem('im_orders', JSON.stringify(updated));
      return updated;
    });
    setCartItems([]); 
    setCheckoutSummary(null); 
    setSuccessOrder(orderData); 

    // 2. Trigger automated Order Confirmation Email via Resend
    sendOrderConfirmationEmail(orderData)
      .then((res) => {
        if (res && res.success) {
          console.log(`✅ [App] Order confirmation email dispatched for #${orderData.id}`);
          setAuthToast(`✨ Order #${orderData.id} placed! Confirmation email sent to ${orderData.shippingDetails?.email || 'your email'}.`);
        } else if (res && res.error) {
          console.error(`🚨 [App Email Error] Order confirmation email dispatch issue for #${orderData.id}:`, res.error);
        }
      })
      .catch(err => {
        console.error(`🚨 [App Exception] Order confirmation email trigger exception for #${orderData.id}:`, err);
      });
    
    // Mark subscriber coupon as used so it doesn't auto-apply to future carts
    localStorage.setItem('im_newsletter_promo_used', 'true');
    setAutoAppliedPromo('');

    // 3. Save directly to Supabase DB with correct column mapping (`shipping` instead of `shipping_fee`)
    // The customer may already have paid, so retry and tell them if it still can't be stored.
    if (supabase) {
      const dbOrder = mapClientOrderToDb(orderData);
      let saved = false;
      for (let attempt = 1; attempt <= SAVE_ORDER_ATTEMPTS && !saved; attempt++) {
        if (attempt > 1) await new Promise(resolve => setTimeout(resolve, attempt * 1000));
        try {
          const { error } = await supabase.from('orders').insert(dbOrder);
          if (error?.code === '23505') {
            // ID already stored: fine if an earlier attempt of ours got through
            const { data: existing } = await supabase.from('orders').select('timestamp').eq('id', dbOrder.id).maybeSingle();
            saved = !!existing && new Date(existing.timestamp).getTime() === new Date(dbOrder.timestamp).getTime();
            break;
          }
          if (error) throw error;
          saved = true;
        } catch (err) {
          console.error(`Saving order #${orderData.id} failed (attempt ${attempt}):`, err.message || err);
        }
      }
      if (!saved) setUnsavedOrderId(orderData.id);
    }
  };

  // Robust Supabase Product Database Persister
  const saveProductToSupabase = async (prod) => {
    if (!supabase) return { success: true };
    try {
      const payload = mapClientProductToDb(prod);
      
      // Stage 1: Full payload upsert
      const { error: err1 } = await supabase.from('products').upsert(payload);
      if (!err1) {
        console.log(`✅ [Supabase] Product ${prod.id} ("${prod.title}") saved to live database.`);
        return { success: true };
      }

      console.warn('⚠️ Supabase product upsert (Stage 1 notice):', err1.message);

      // Stage 2: Core payload upsert stripping optional columns if schema differs
      const corePayload = {
        id: payload.id,
        title: payload.title,
        category: payload.category,
        price: payload.price,
        rating: payload.rating,
        reviews_count: payload.reviews_count,
        description: payload.description,
        details: payload.details,
        images: payload.images,
        variants: payload.variants,
        customizable: payload.customizable,
        best_seller: payload.best_seller,
        occasion: payload.occasion,
        highlights: payload.highlights
      };

      const { error: err2 } = await supabase.from('products').upsert(corePayload);
      if (!err2) {
        console.log(`✅ [Supabase] Product ${prod.id} saved to DB via core payload.`);
        return { success: true };
      }

      console.error('🚨 Supabase product upsert (Stage 2 error):', err2.message);
      return { success: false, error: err2.message };
    } catch (err) {
      console.error('Product DB save exception:', err);
      return { success: false, error: err.message || String(err) };
    }
  };

  // Admin adjustments
  const handleAddProduct = async (newProd) => {
    setProductsList(prev => {
      return prev.some(p => p.id === newProd.id) ? prev.map(p => p.id === newProd.id ? newProd : p) : [newProd, ...prev];
    });
    const res = await saveProductToSupabase(newProd);
    // Refresh live products from DB
    try {
      const { data: prodData } = await supabase.from('products').select('*').order('created_at', { ascending: false });
      if (prodData && Array.isArray(prodData) && prodData.length > 0) {
        setProductsList(prodData.map(mapDbProductToClient));
      }
    } catch (e) {}
    return res;
  };

  const handleDeleteProduct = async (id) => {
    setProductsList(prev => prev.filter(p => p.id !== id));
    if (supabase) {
      try {
        await supabase.from('products').delete().eq('id', id);
        const { data: prodData } = await supabase.from('products').select('*').order('created_at', { ascending: false });
        if (prodData && Array.isArray(prodData)) {
          setProductsList(prodData.map(mapDbProductToClient));
        }
      } catch (err) {
        console.warn('Product delete notice:', err);
      }
    }
  };

  const handleUpdateProduct = async (updatedProd) => {
    setProductsList(prev => prev.map(p => p.id === updatedProd.id ? updatedProd : p));
    const res = await saveProductToSupabase(updatedProd);
    try {
      const { data: prodData } = await supabase.from('products').select('*').order('created_at', { ascending: false });
      if (prodData && Array.isArray(prodData) && prodData.length > 0) {
        setProductsList(prodData.map(mapDbProductToClient));
      }
    } catch (e) {}
    return res;
  };
  const handleClearAllOrders = async () => {
    try {
      setOrdersList([]);
      localStorage.removeItem('im_orders');
      localStorage.removeItem('inibymaya_orders');
      if (supabase) {
        const { error } = await supabase.from('orders').delete().neq('id', '0');
        if (error) console.error('Supabase DB clear orders error:', error.message);
      }
      return true;
    } catch (e) {
      console.error('Error clearing all orders:', e);
      return false;
    }
  };

  const handleDeleteSingleOrder = async (orderId) => {
    try {
      setOrdersList(prev => {
        const updated = prev.filter(o => String(o.id) !== String(orderId));
        safeSetItem('im_orders', JSON.stringify(updated));
        return updated;
      });
      if (supabase) {
        const { error } = await supabase.from('orders').delete().eq('id', orderId);
        if (error) console.error('Supabase DB delete order error:', error.message);
      }
      return true;
    } catch (e) {
      console.error('Error deleting single order:', e);
      return false;
    }
  };

  // Customers may only cancel their own order, and only before it ships
  const handleCancelMyOrder = async (orderId) => {
    const { data: cancelled, error } = await supabase.rpc('cancel_my_order', { order_id: orderId });
    if (error || !cancelled) {
      if (error) console.error('Cancelling order failed:', error.message);
      setAuthToast(`We couldn't cancel order ${orderId}. Please contact us at ${boutiqueSettings.email}.`);
      setTimeout(() => setAuthToast(null), 6000);
      return;
    }
    const order = ordersList.find(o => o.id === orderId);
    setOrdersList(prev => prev.map(o => o.id === orderId ? { ...o, status: 'Cancelled by Customer' } : o));
    if (order) {
      sendOrderCancelledEmail({ ...order, status: 'Cancelled by Customer' })
        .catch(err => console.warn('Cancellation email failed:', err));
    }
  };

  const handleUpdateOrderStatus = async (orderId, nextStatus, trackingNum = '') => {
    let targetOrder = null;
    setOrdersList(prev => prev.map(order => {
      if (order.id === orderId) {
        targetOrder = {
          ...order,
          status: nextStatus,
          trackingNumber: trackingNum || order.trackingNumber || ''
        };
        return targetOrder;
      }
      return order;
    }));

    // Trigger automated Resend email notifications based on status
    if (targetOrder) {
      if (nextStatus === 'Shipped') {
        sendOrderShippedEmail(targetOrder, trackingNum).catch(err => console.warn('Resend Shipped Email notice:', err));
      } else if (nextStatus === 'Delivered') {
        sendOrderDeliveredEmail(targetOrder).catch(err => console.warn('Resend Delivered Email notice:', err));
      } else if (nextStatus === 'Cancelled' || nextStatus === 'Cancelled by Customer') {
        sendOrderCancelledEmail(targetOrder).catch(err => console.warn('Resend Cancelled Email notice:', err));
      } else if (nextStatus === 'Pattern Drafting' || nextStatus === 'Stitching in Progress') {
        sendStitchingProgressEmail(targetOrder, nextStatus).catch(err => console.warn('Resend Atelier Email notice:', err));
      }
    }

    if (supabase) {
      const { error } = await supabase.from('orders')
        .update({ 
          status: nextStatus, 
          tracking_number: trackingNum 
        })
        .eq('id', orderId);
      if (error) {
        console.error('Supabase orders status update failed:', error.message);
      }
    }
  };

  // Promo Configuration sync helpers
  const handleAddPromo = async (newPromo) => {
    setPromosList(prev => [...prev, newPromo]);
    if (supabase) {
      await supabase.from('promos').insert(mapClientPromoToDb(newPromo));
    }
  };
  const handleDeletePromo = async (code) => {
    setPromosList(prev => prev.filter(p => p.code !== code));
    if (supabase) {
      await supabase.from('promos').delete().eq('code', code);
    }
  };

  // Reels Configuration sync helpers
  const handleAddReel = async (newReel) => {
    setReelsList(prev => {
      const updated = prev.some(r => r.id === newReel.id) ? prev.map(r => r.id === newReel.id ? newReel : r) : [...prev, newReel];
      safeSetItem('im_reels', JSON.stringify(updated));
      return updated;
    });

    if (supabase) {
      try {
        const { error } = await supabase.from('reels').upsert(mapClientReelToDb(newReel));
        if (error) {
          console.error('Supabase reels table upsert failed:', error.message, error);
        }
      } catch (err) {
        console.error('Failed to sync reel with Supabase:', err);
      }
    }
  };
  const handleDeleteReel = async (id) => {
    setReelsList(prev => {
      const updated = prev.filter(r => r.id !== id);
      safeSetItem('im_reels', JSON.stringify(updated));
      return updated;
    });
    if (supabase) {
      await supabase.from('reels').delete().eq('id', id);
    }
  };

  // Testimonials Configuration sync helpers
  const handleAddTestimonial = async (newT) => {
    setTestimonialsList(prev => [...prev, newT]);
    if (supabase) {
      try {
        await supabase.from('testimonials').insert({
          id: newT.id,
          name: newT.name,
          image_url: newT.imageUrl,
          quote: newT.quote,
          rating: newT.rating,
          tag: newT.tag
        });
      } catch (err) {
        console.error('Failed to sync insert testimonial with Supabase:', err);
      }
    }
  };

  const handleDeleteTestimonial = async (id) => {
    setTestimonialsList(prev => prev.filter(t => t.id !== id));
    if (supabase) {
      try {
        await supabase.from('testimonials').delete().eq('id', id);
      } catch (err) {
        console.error('Failed to sync delete testimonial with Supabase:', err);
      }
    }
  };

  const handleSaveSettings = async (newSettings) => {
    const merged = { ...boutiqueSettings, ...newSettings };
    setBoutiqueSettings(merged);
    safeSetItem('im_settings', JSON.stringify(merged));
    if (supabase) {
      try {
        const updates = Object.keys(newSettings).map(key => ({
          key,
          value: newSettings[key]
        }));
        await supabase.from('settings').upsert(updates);
      } catch (err) {
        console.error('Failed to sync settings updates with Supabase:', err);
      }
    }
  };

  // Open the shop with exactly this category/search, dropping any earlier filters
  const goToShop = ({ category = '', search = '' } = {}) => {
    setSelectedProduct(null);
    setSuccessOrder(null);
    setPreselectedSize(null);
    setSelectedCategoryFilter(category);
    setSearchQuery(search);
    setShopVisit(v => v + 1);
    setActivePage('shop');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const goToInfo = (tab) => {
    setSelectedProduct(null);
    setSuccessOrder(null);
    setInfoPageTab(tab);
    setActivePage('info');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Footer collection links: the shop's own categories that currently have products
  const footerCategories = useMemo(() => {
    const key = (name) => String(name || '').trim().toLowerCase();
    const stocked = new Map(customerProducts.map(p => [key(p.category), String(p.category).trim()]));
    let configured = [];
    try { configured = JSON.parse(boutiqueSettings.categories || '[]').map(c => c.name); } catch {}
    const ordered = [...configured, ...stocked.values()].filter(name => stocked.has(key(name)));
    return [...new Map(ordered.map(name => [key(name), String(name).trim()])).values()].slice(0, 6);
  }, [customerProducts, boutiqueSettings.categories]);

  const handleSearchToggle = () => {
    // Search is now handled inline by the Header component itself
  };

  // User-specific order history
  const userOrderHistory = currentUser ? ordersList.filter(o => o.user_id === currentUser.id) : [];

  return (
    <>
      {successOrder && <ConfettiEffect />}
      <Header 
        activePage={activePage}
        setActivePage={(page) => {
          if (page === 'shop') {
            goToShop();
            return;
          }
          setActivePage(page);
          setSuccessOrder(null);
          setSelectedProduct(null);
        }}
        onCustomTailoringClick={() => goToShop({ search: 'custom tailoring' })}
        onAboutClick={() => goToInfo('about-us')}
        cartCount={cartItems.reduce((acc, item) => acc + item.quantity, 0)}
        onCartClick={() => setIsCartOpen(true)}
        onProfileClick={handleOpenProfile}
        user={currentUser}
        isAdmin={isAdmin}
        logout={handleLogout}
        onSearchToggle={handleSearchToggle}
        favoritesCount={favorites.length}
        onFavoritesClick={() => {
          setActivePage('favorites');
          setSuccessOrder(null);
          setSelectedProduct(null);
        }}
        boutiqueSettings={boutiqueSettings}
        settingsReady={settingsReady}
        products={customerProducts}
        onProductClick={(prod) => {
          setSelectedProduct(prod);
          setSuccessOrder(null);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onViewAll={(q) => goToShop({ search: q })}
      />

      {/* Main Content Layout routing */}
      <main className="main-content-layout">
        {successOrder ? (
          // Order Confirmation Success Screen
          <div className="order-success-screen container animate-slideUp">
            <div className="success-badge-circle">
              <CheckCircle2 size={48} />
            </div>
            <h1>Your Couture Order is Placed!</h1>
            <p className="order-sub-heading">Thank you for shopping with InibyMaya. Your traditional garment details are logged in our tailoring workshop.</p>
            
            {unsavedOrderId === successOrder.id && (
              <div role="alert" style={{ background: '#fef2f2', border: '1px solid #fecaca', color: '#991b1b', borderRadius: '8px', padding: '14px 18px', margin: '0 0 20px', fontSize: '14px', lineHeight: 1.6, textAlign: 'left' }}>
                <strong>We couldn't register this order in our system.</strong> Please don't pay again. Contact us at {boutiqueSettings.email} or {boutiqueSettings.phone} with Order ID <strong>{successOrder.id}</strong>
                {successOrder.paymentId && <> and Payment ID <strong>{successOrder.paymentId}</strong></>}, and we'll confirm it for you.
              </div>
            )}

            <div className="success-card">
              <div className="card-header">
                <div>
                  <span>Order ID</span>
                  <h3>{successOrder.id}</h3>
                </div>
                <div>
                  <span>Estimated Delivery</span>
                  <h3>
                    {successOrder.items.some(i => i.wantsCustomStitching) 
                      ? '7 to 10 Business Days (Custom Tailored)' 
                      : '5 to 10 Business Days'
                    }
                  </h3>
                </div>
              </div>
              
              <div className="success-items-list">
                {successOrder.items.map((item, idx) => (
                  <div key={idx} className="success-item-row">
                    <SmartImg src={item.product.images[0]} alt={item.product.title} />
                    <div className="item-detail-column">
                      <h4>{item.product.title}</h4>
                      <span>Qty: {item.quantity} | Color: {item.color} | Size: {item.size}</span>
                      {item.wantsCustomStitching && (
                        <span className="tailoring-pill">Bespoke Fit Required</span>
                      )}
                    </div>
                    <strong className="item-price">₹{(item.price * item.quantity).toLocaleString('en-IN')}</strong>
                  </div>
                ))}
              </div>

              <div className="success-totals-box">
                <div className="total-row">
                  <span>Shipping</span>
                  <span>{successOrder.shipping === 0 ? 'FREE' : `₹${successOrder.shipping}`}</span>
                </div>
                <div className="total-row grand">
                  <span>{isPaidOnline(successOrder) ? 'Amount Paid (Razorpay)' : 'Amount Due (COD)'}</span>
                  <span>₹{successOrder.total.toLocaleString('en-IN')}</span>
                </div>
              </div>

              {(successOrder.status === 'Cancelled' || successOrder.status === 'Cancelled by Customer') && (
                <div className="order-cancelled-callout-bar animate-fadeIn" style={{ margin: '0 20px 20px' }}>
                  This order has been cancelled
                </div>
              )}

              <div className="success-shipping-info">
                <div className="info-block">
                  <Truck size={18} />
                  <div>
                    <h5>Shipping To</h5>
                    <p>{successOrder.shippingDetails.name}</p>
                    <p>{successOrder.shippingDetails.address}, {successOrder.shippingDetails.city} - {successOrder.shippingDetails.pincode}</p>
                  </div>
                </div>
                <div className="info-block">
                  <Calendar size={18} />
                  <div>
                    <h5>Status Updates</h5>
                    <p>Tracking updates and invoices will be sent to {currentUser?.email}.</p>
                  </div>
                </div>
              </div>
            </div>

            <div className="success-actions" style={{ display: 'flex', flexDirection: 'column', gap: '12px', width: '100%', maxWidth: '440px', margin: '24px auto 0' }}>
              <button className="btn-primary back-to-shop-btn" style={{ width: '100%' }} onClick={() => goToShop()}>
                <ArrowLeft size={16} />
                <span>Continue Shopping</span>
              </button>
              
              {successOrder.status !== 'Cancelled' && successOrder.status !== 'Cancelled by Customer' && (
                <button 
                  className="cancel-order-success-btn"
                  onClick={() => {
                    if (window.confirm(`Are you sure you want to cancel order ${successOrder.id}?`)) {
                      handleUpdateOrderStatus(successOrder.id, 'Cancelled by Customer', successOrder.trackingNumber);
                      setSuccessOrder(prev => ({ ...prev, status: 'Cancelled by Customer' }));
                    }
                  }}
                >
                  Cancel Order
                </button>
              )}
            </div>
          </div>
        ) : selectedProduct ? (
          <ProductDetailModal 
            key={selectedProduct.id}
            product={selectedProduct}
            onClose={() => setSelectedProduct(null)}
            onAddToCart={handleAddToCart}
            preselectedSize={preselectedSize}
            allProducts={customerProducts}
            onProductClick={(prod, size) => {
              if (size) setPreselectedSize(size);
              setSelectedProduct(prod);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onQuickViewClick={(prod, size) => {
              if (size) setPreselectedSize(size);
              setQuickViewProduct(prod);
            }}
            favorites={favorites}
            onToggleFavorite={handleToggleFavorite}
            boutiqueSettings={boutiqueSettings}
          />
        ) : activePage === 'home' ? (
          // Home Page
          <>
            {/* 1. Banner (Hero Multi-Slide Carousel) */}
            <Hero 
              onShopClick={() => goToShop()}
              settings={boutiqueSettings}
            />

            {/* 2. Shop by Categories */}
            <CategoryStrip
              categories={(() => {
                try { return JSON.parse(boutiqueSettings.categories || '[]'); } catch { return []; }
              })()}
              products={customerProducts}
              onCategoryClick={(filter) => goToShop({ category: filter === 'custom' ? 'Custom Tailoring' : filter })}
            />

            {/* 2b. Offers Banner (Placed after Shop by Category) */}
            <OffersBanner 
              onShopClick={() => goToShop()}
              settings={boutiqueSettings}
            />

            {/* 3. New Arrival */}
            <section className="new-arrivals-section container">
              <div className="section-header-centered">
                <h2>New Arrivals</h2>
                <p>Fresh drops & handwoven additions curated every week for the modern wardrobe.</p>
              </div>
              {(() => {
                const newArrivalList = customerProducts.filter(p => Boolean(p.newArrival));
                const displayList = newArrivalList.length > 0 ? newArrivalList : customerProducts;
                if (!displayList || displayList.length === 0) return null;
                return (
                  <div className="homepage-products-carousel-wrapper">
                    <button 
                      className="product-nav-btn prev" 
                      onClick={() => handleScrollProducts('new-arrivals-carousel', 'left')} 
                      aria-label="Previous New Arrival Products"
                    >
                      <ChevronLeft size={22} />
                    </button>
                    <button 
                      className="product-nav-btn next" 
                      onClick={() => handleScrollProducts('new-arrivals-carousel', 'right')} 
                      aria-label="Next New Arrival Products"
                    >
                      <ChevronRight size={22} />
                    </button>
                    <div 
                      id="new-arrivals-carousel" 
                      className="homepage-products-slider"
                      tabIndex="0"
                      onKeyDown={(e) => {
                        if (e.key === 'ArrowLeft') handleScrollProducts('new-arrivals-carousel', 'left');
                        if (e.key === 'ArrowRight') handleScrollProducts('new-arrivals-carousel', 'right');
                      }}
                    >
                      {displayList.map(product => (
                        <div key={product.id} className="homepage-product-slide">
                          <ProductCard 
                            product={product}
                            isFavorite={favorites.includes(product.id)}
                            onToggleFavorite={handleToggleFavorite}
                            onProductClick={(prod, size) => {
                              if (size) setPreselectedSize(size);
                              setSelectedProduct(prod);
                              window.scrollTo({ top: 0, behavior: 'smooth' });
                            }}
                            onQuickViewClick={(prod, size) => {
                              if (size) setPreselectedSize(size);
                              setQuickViewProduct(prod);
                            }}
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}
              <div className="view-all-row">
                <button className="btn-primary" onClick={() => goToShop({ category: 'New Arrivals' })}>
                  Explore All New Arrivals
                </button>
              </div>
            </section>

            {/* 4. Shop By Occasion */}
            <section className="occasion-section container">
              <div className="section-header-centered">
                <h2>Shop By Occasion</h2>
                <p>Curated ensembles designed for every moment, from intimate home gatherings to grand celebrations.</p>
              </div>

              <div className="occasion-grid">
                {(() => {
                  let occasions = [];
                  try { occasions = JSON.parse(boutiqueSettings.occasions || '[]'); } catch {}
                  if (!occasions.length) {
                    occasions = [
                      { name: 'Festive Couture', image: 'https://images.unsplash.com/photo-1583391733956-3750e0ff4e8b?q=80&w=800', filter: 'anarkali' },
                      { name: 'Daily Elegance', image: 'https://images.unsplash.com/photo-1609357518652-6cf0416f0cbe?q=80&w=800', filter: 'cotton' },
                      { name: 'Formal Grace', image: 'https://images.unsplash.com/photo-1610030469983-98e550d6193c?q=80&w=800', filter: 'straight' },
                      { name: 'Celebrations', image: 'https://images.unsplash.com/photo-1595777457583-95e059d581b8?q=80&w=800', filter: 'set' }
                    ];
                  }
                  return occasions.map((occ, idx) => (
                    <div 
                      key={occ.filter || idx}
                      className="occasion-card" 
                      onClick={() => goToShop({ category: occ.name || occ.filter })}
                    >
                      <div className="occasion-image-wrapper">
                        <SmartImg src={occ.image} alt={occ.name} className="occasion-image" />
                      </div>
                      <div className="occasion-title-strip">
                        <span>{occ.name}</span>
                      </div>
                    </div>
                  ));
                })()}
              </div>
            </section>

            {/* 5. Our Bestseller */}
            <section className="bestsellers-spotlight container">
              <div className="section-header-centered">
                <h2>Our Bestsellers</h2>
                <p>Explore traditional silhouettes loved by our patrons across the country.</p>
              </div>
              {customerProducts.length > 0 ? (
                (() => {
                  const bestsellersList = customerProducts.filter(p => Boolean(p.bestSeller));
                  const displayList = bestsellersList.length > 0 ? bestsellersList : customerProducts;
                  return (
                    <div className="homepage-products-carousel-wrapper">
                      <button 
                        className="product-nav-btn prev" 
                        onClick={() => handleScrollProducts('bestsellers-carousel', 'left')} 
                        aria-label="Previous Bestseller Products"
                      >
                        <ChevronLeft size={22} />
                      </button>
                      <button 
                        className="product-nav-btn next" 
                        onClick={() => handleScrollProducts('bestsellers-carousel', 'right')} 
                        aria-label="Next Bestseller Products"
                      >
                        <ChevronRight size={22} />
                      </button>
                      <div 
                        id="bestsellers-carousel" 
                        className="homepage-products-slider"
                        tabIndex="0"
                        onKeyDown={(e) => {
                          if (e.key === 'ArrowLeft') handleScrollProducts('bestsellers-carousel', 'left');
                          if (e.key === 'ArrowRight') handleScrollProducts('bestsellers-carousel', 'right');
                        }}
                      >
                        {displayList.map(product => (
                          <div key={product.id} className="homepage-product-slide">
                            <ProductCard 
                              product={product}
                              isFavorite={favorites.includes(product.id)}
                              onToggleFavorite={handleToggleFavorite}
                              onProductClick={(prod, size) => {
                                if (size) setPreselectedSize(size);
                                setSelectedProduct(prod);
                                window.scrollTo({ top: 0, behavior: 'smooth' });
                              }}
                              onQuickViewClick={(prod, size) => {
                                if (size) setPreselectedSize(size);
                                setQuickViewProduct(prod);
                              }}
                            />
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })()
              ) : (
                <div style={{ textAlign: 'center', padding: '40px 20px', color: 'var(--color-text-secondary)', fontSize: '14px' }}>
                  <p>No active boutique creations yet. Publish products from the Admin Console to feature them here.</p>
                </div>
              )}
              <div className="view-all-row">
                <button className="btn-primary" onClick={() => goToShop()}>View Entire Collection</button>
              </div>
            </section>

            {/* 6. Reels */}
            <section className="reels-section container">
              <div className="section-header-centered">
                <h2>Couture In Motion</h2>
                <p>Experience the flow, weight, and texture of our hand-crafted silhouettes in real-time motion loops.</p>
              </div>
              
              <div className="reels-section-wrapper">
                <button className="reels-nav-btn prev" onClick={() => handleScrollReels('left')} aria-label="Previous Reels">
                  <ChevronLeft size={20} />
                </button>
                <button className="reels-nav-btn next" onClick={() => handleScrollReels('right')} aria-label="Next Reels">
                  <ChevronRight size={20} />
                </button>

                {reelsList.length > 0 ? (
                  <div className="reels-carousel-container scroll-layout">
                    {reelsList.map(reel => (
                      <ReelCard
                        key={reel.id}
                        reel={reel}
                        onShopOutfit={() => {
                          if (reel.productId) {
                            const matched = customerProducts.find(p => p.id === reel.productId) || productsList.find(p => p.id === reel.productId);
                            if (matched) setSelectedProduct(matched);
                          }
                        }}
                      />
                    ))}
                  </div>
                ) : (
                  <div className="empty-reels-notice">
                    <p>No video reels active. Open the Admin Console to add reels showcases.</p>
                  </div>
                )}
              </div>
            </section>

            {/* 4. Patron Testimonials */}
            <section className="testimonials-section container">
              <div className="section-header-centered">
                <h2>Hear from our customers</h2>
                <p>Real stories from patrons who wear their confidence in every thread.</p>
              </div>

              <div className="testimonials-carousel-wrapper">
                <button className="reels-nav-btn prev" onClick={() => handleScrollTestimonials('left')} aria-label="Previous Testimonials">
                  <ChevronLeft size={20} />
                </button>
                <button className="reels-nav-btn next" onClick={() => handleScrollTestimonials('right')} aria-label="Next Testimonials">
                  <ChevronRight size={20} />
                </button>

                <div className="testimonials-carousel-container">
                  {testimonialsList.map(t => (
                    <div key={t.id} className="testimonial-slide-card">
                      {t.imageUrl && <SmartImg src={t.imageUrl} alt={`${t.name} wearing outfit`} className="testimonial-cust-img" />}
                      <div className="testimonial-card-details">
                        <p className="testimonial-card-quote">"{t.quote}"</p>
                        <div className="stars-row">
                          {Array.from({ length: t.rating || 5 }).map((_, i) => (
                            <Star key={i} size={14} fill="currentColor" />
                          ))}
                        </div>
                        <strong className="testimonial-card-name">{t.name}</strong>
                        <span className="testimonial-card-tag">{t.tag || 'HAY!'}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              {/* Social Proof Footer inside Testimonials */}
              <div className="social-proof-inner">
                <h3 className="social-proof-headline">Trusted by 4 Lakh+ Women Across India</h3>
                <p className="social-proof-subtext">From first-time buyers to loyal patrons — every woman who wears InibyMaya carries a piece of handcrafted tradition.</p>
                <div className="social-proof-stats-row">
                  <div className="social-proof-stat">
                    <div className="stars-row social-proof-stars">
                      <Star size={20} fill="currentColor" />
                      <Star size={20} fill="currentColor" />
                      <Star size={20} fill="currentColor" />
                      <Star size={20} fill="currentColor" />
                      <Star size={20} fill="currentColor" />
                    </div>
                    <span className="social-proof-rating">4.89 ★ (1,867 reviews)</span>
                  </div>
                </div>
              </div>
            </section>
          </>
        ) : activePage === 'shop' ? (
          // Catalog Page
          <ProductGrid 
            key={`${shopVisit}-${selectedCategoryFilter}`}
            products={customerProducts} 
            onProductClick={(prod) => {
              setSelectedProduct(prod);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onQuickViewClick={(prod, size) => {
              if (size) setPreselectedSize(size);
              setQuickViewProduct(prod);
            }} 
            searchQuery={searchQuery}
            setSearchQuery={setSearchQuery}
            selectedSize={preselectedSize}
            setSelectedSize={setPreselectedSize}
            favorites={favorites}
            onToggleFavorite={handleToggleFavorite}
            initialCategory={selectedCategoryFilter}
            onClearInitialCategory={() => setSelectedCategoryFilter('')}
            boutiqueSettings={boutiqueSettings}
          />
        ) : activePage === 'favorites' ? (
          // Favorites Page
          <div className="favorites-page-container container">
            <div className="section-header-centered" style={{ marginBottom: '40px' }}>
              <h2>My Favorites</h2>
              <p>Keep track of the custom couture styles you love the most.</p>
            </div>
            {favorites.length > 0 ? (
              <div className="catalog-products-grid animate-slideUp">
                {customerProducts
                  .filter(p => favorites.includes(p.id))
                  .map(product => (
                    <ProductCard 
                      key={product.id}
                      product={product}
                      isFavorite={true}
                      onToggleFavorite={handleToggleFavorite}
                      onProductClick={(prod, size) => {
                        if (size) setPreselectedSize(size);
                        setSelectedProduct(prod);
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                      onQuickViewClick={(prod, size) => {
                        if (size) setPreselectedSize(size);
                        setQuickViewProduct(prod);
                      }}
                    />
                  ))
                }
              </div>
            ) : (
              <div className="favorites-empty-state card animate-slideUp" style={{ border: '1px dashed var(--color-border)', borderRadius: '12px' }}>
                <div className="favorites-empty-icon" style={{ display: 'flex', justifyContent: 'center' }}>
                  <Heart size={48} strokeWidth={1} style={{ color: 'var(--color-border)' }} />
                </div>
                <h3>Your wishlist is empty</h3>
                <p>Browse our curated collections of premium long kurtas, anarkalis, and suit sets to save your favorites here.</p>
                <button className="btn-primary" onClick={() => goToShop()}>
                  Browse Collection
                </button>
              </div>
            )}
          </div>
        ) : isAdminPage && !isAdmin ? (
          <div className="container" style={{ padding: '120px 20px', textAlign: 'center' }}>
            {adminAccess === 'checking' ? (
              <p>Checking access…</p>
            ) : (
              <>
                <h2>Store managers only</h2>
                <p style={{ margin: '12px 0 24px' }}>
                  {currentUser ? `${currentUser.email} doesn't have access to the store console.` : 'Please log in with a store manager account.'}
                </p>
                <button className="btn-primary" onClick={() => setIsAuthOpen(true)}>
                  {currentUser ? 'View My Account' : 'Log In'}
                </button>
              </>
            )}
          </div>
        ) : isAdminPage ? (
          // Admin Dashboard
          <AdminDashboard 
            products={productsList}
            orders={ordersList}
            onAddProduct={handleAddProduct}
            onDeleteProduct={handleDeleteProduct}
            onUpdateProduct={handleUpdateProduct}
            onUpdateOrderStatus={handleUpdateOrderStatus}
            onDeleteOrder={handleDeleteSingleOrder}
            onClearAllOrders={handleClearAllOrders}
            promosList={promosList}
            setPromosList={setPromosList}
            reelsList={reelsList}
            setReelsList={setReelsList}
            onAddPromo={handleAddPromo}
            onDeletePromo={handleDeletePromo}
            onAddReel={handleAddReel}
            onDeleteReel={handleDeleteReel}
            testimonialsList={testimonialsList}
            onAddTestimonial={handleAddTestimonial}
            onDeleteTestimonial={handleDeleteTestimonial}
            boutiqueSettings={boutiqueSettings}
            onSaveSettings={handleSaveSettings}
            isDbRlsActive={isDbRlsActive}
          />
        ) : activePage === 'info' ? (
          <InfoPage 
            tab={infoPageTab}
            setTab={setInfoPageTab}
            boutiqueSettings={boutiqueSettings}
          />
        ) : null}
      </main>

      {/* Footer */}
      <footer className="footer-section">
        <div className="footer-container container">
          <div className="footer-column brand-col">
            <div className="footer-logo-wrapper" style={{ marginBottom: '4px' }}>
              <img src="/footer-logo.png" alt="INI By Maya" className="footer-logo-img" style={{ height: '90px', width: 'auto', maxWidth: '100%', objectFit: 'contain', display: 'block' }} />
            </div>
            <p className="footer-desc">{boutiqueSettings.description}</p>
            <div className="footer-contact">
              <p className="footer-contact-item"><strong>Email:</strong> {boutiqueSettings.email}</p>
              <p className="footer-contact-item"><strong>Phone:</strong> {boutiqueSettings.phone}</p>
            </div>
            <div className="footer-instagram-card">
              <a 
                href="https://www.instagram.com/inibymaya?igsh=MWl1MXh3anNucDJyNg==" 
                target="_blank" 
                rel="noopener noreferrer"
                className="insta-profile-wrapper"
                title="Follow INI By Maya on Instagram"
              >
                <div className="insta-story-ring">
                  <div className="insta-avatar-circle">
                    <img src="/footer-logo.png" alt="INI by Maya" className="insta-avatar-img" />
                  </div>
                </div>
                <div className="insta-profile-details">
                  <div className="insta-handle-row">
                    <span className="insta-profile-name">INI BY MAYA</span>
                    <svg className="insta-verified-badge" width="14" height="14" viewBox="0 0 24 24" fill="#3897f0">
                      <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15l-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z"/>
                    </svg>
                  </div>
                  <span className="insta-profile-username">@inibymaya</span>
                  <span className="insta-followers-tag">Join 50K+ Couture Community</span>
                </div>
              </a>
              <a 
                href="https://www.instagram.com/inibymaya?igsh=MWl1MXh3anNucDJyNg==" 
                target="_blank" 
                rel="noopener noreferrer"
                className="insta-follow-btn"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="2" y="2" width="20" height="20" rx="5" ry="5"></rect>
                  <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"></path>
                  <line x1="17.5" y1="6.5" x2="17.51" y2="6.5"></line>
                </svg>
                <span>Follow</span>
              </a>
            </div>
          </div>
          <div className="footer-column">
            <h4>Boutique Collections</h4>
            <ul>
              {footerCategories.map(name => (
                <li key={name}><button style={{ textTransform: 'capitalize' }} onClick={() => goToShop({ category: name })}>{name.toLowerCase()}</button></li>
              ))}
              <li><button onClick={() => goToShop()}>Shop All</button></li>
            </ul>
          </div>
          <div className="footer-column">
            <h4>Customer Support</h4>
            <ul>
              <li><button onClick={() => goToInfo('about-us')}>About Us</button></li>
              <li><button onClick={() => goToInfo('faq')}>FAQ</button></li>
              <li><button onClick={() => goToInfo('track-order')}>Track Couture Order</button></li>
              <li><button onClick={() => goToInfo('contact-care')}>Contact Care</button></li>
              <li><button onClick={() => goToInfo('fit-guide')}>Couture Fit Guide</button></li>
            </ul>
          </div>
          <div className="footer-column">
            <h4>Store Policies</h4>
            <ul>
              <li><button onClick={() => goToInfo('shipping-delivery')}>Shipping & Delivery</button></li>
              <li><button onClick={() => goToInfo('returns-alterations')}>Returns & Alterations</button></li>
              <li><button onClick={() => goToInfo('privacy-policy')}>Privacy Policy</button></li>
              <li><button onClick={() => goToInfo('terms')}>Terms of Service</button></li>
            </ul>
          </div>
        </div>
        <div className="footer-copyright">
          <p>© 2026 InibyMaya Couture. All rights reserved. Crafting premium heritage silhouettes.</p>
        </div>
      </footer>

      {/* MODALS */}

      {/* 1. Slide Out Cart Drawer */}
      {isCartOpen && (
        <CartDrawer 
          cartItems={cartItems}
          onClose={() => setIsCartOpen(false)}
          onUpdateQty={handleUpdateQty}
          onRemoveItem={handleRemoveCartItem}
          onCheckoutClick={handleCheckoutTrigger}
          promosList={promosList}
          appliedCode={autoAppliedPromo}
          onAppliedCodeChange={setAutoAppliedPromo}
          boutiqueSettings={boutiqueSettings}
        />
      )}

      {/* 3. Auth Modal (Supabase simulator) */}
      {isAuthOpen && (
        <AuthModal 
          user={currentUser}
          login={handleLogin}
          signup={handleSignup}
          logout={handleLogout}
          onClose={() => setIsAuthOpen(false)}
          orderHistory={userOrderHistory}
          onCancelOrder={handleCancelMyOrder}
          isAdmin={isAdmin}
        />
      )}

      {/* 4. Checkout Modal (Razorpay + COD) */}
      {checkoutSummary && (
        <CheckoutModal 
          cartItems={cartItems}
          priceSummary={checkoutSummary}
          onClose={() => setCheckoutSummary(null)}
          onOrderSuccess={handleOrderSuccess}
          user={currentUser}
          boutiqueSettings={boutiqueSettings}
        />
      )}

      {/* 5. Subscribe Offer Newsletter Modal Popup */}
      {showOfferModal && (
        <div className="newsletter-overlay" onClick={() => { setShowOfferModal(false); localStorage.setItem('im_offer_modal_shown', 'true'); }}>
          <div className="newsletter-modal animate-slideDown" onClick={(e) => e.stopPropagation()}>
            <button 
              className="modal-close-btn" 
              onClick={() => { setShowOfferModal(false); localStorage.setItem('im_offer_modal_shown', 'true'); }}
            >
              <X size={18} />
            </button>
            
            <div className="newsletter-logo-header" style={{ display: 'flex', justifyContent: 'center', marginBottom: '16px' }}>
              <img src="/logo.png" alt="INI By Maya" style={{ height: '42px', width: 'auto' }} />
            </div>
            
            {offerSuccess ? (
              <div className="newsletter-success-state animate-fadeIn">
                <div className="success-sparkle" style={{ fontSize: '32px', marginBottom: '12px' }}>✨</div>
                <h3 style={{ fontSize: '20px', fontWeight: '700', marginBottom: '8px', color: '#111827' }}>Welcome to the Club!</h3>
                <p style={{ fontSize: '13.5px', color: '#4b5563', marginBottom: '16px', lineHeight: '1.5' }}>Use the code below at checkout for {boutiqueSettings.newsletterDiscount ?? 10}% off your purchase:</p>
                <div className="discount-code-badge" style={{
                  background: '#f3f4f6',
                  border: '1px dashed var(--color-accent)',
                  color: 'var(--color-accent)',
                  padding: '12px 30px',
                  fontSize: '20px',
                  fontWeight: '700',
                  letterSpacing: '0.1em',
                  borderRadius: '8px',
                  margin: '16px 0 24px',
                  display: 'inline-block'
                }}>
                  {autoAppliedPromo || boutiqueSettings.newsletterPromoCode || 'WELCOME10'}
                </div>
                <div>
                  <button 
                    type="button"
                    className="btn-primary" 
                    onClick={() => { setShowOfferModal(false); localStorage.setItem('im_offer_modal_shown', 'true'); }}
                    style={{ borderRadius: '30px', padding: '10px 24px', fontSize: '13px' }}
                  >
                    Start Shopping
                  </button>
                </div>
              </div>
            ) : (
              <>
                <h3>{boutiqueSettings.newsletterTitle || 'Subscribe and Get 10% OFF'}</h3>
                <p>{boutiqueSettings.newsletterSubtitle || 'No Spam, No Drama – Just Good Clothes'}</p>

                <form onSubmit={handleSubscribeSubmit} className="newsletter-form">
                  <div className="form-group" style={{ marginBottom: 0 }}>
                    <input 
                      type="email" 
                      value={subscriberContact}
                      onChange={(e) => setSubscriberContact(e.target.value)}
                      placeholder="Enter your email address"
                      required
                    />
                  </div>

                  {offerError && <p className="newsletter-error-msg">{offerError}</p>}

                  <button type="submit" className="newsletter-btn">
                    Get discount code
                  </button>
                </form>

                <span className="newsletter-policy-notice">
                  I agree to receive automated marketing updates. View our Privacy Policy and Terms of Service.
                </span>
              </>
            )}
          </div>
        </div>
      )}

      {/* Top Floating Push Notification Toast */}
      {authToast && (
        <div className="top-login-toast">
          <span className="top-login-toast-icon">
            <Sparkles size={18} />
          </span>
          <span>{authToast}</span>
        </div>
      )}

      {/* Quick View Modal Popup */}
      {quickViewProduct && (
        <QuickViewModal
          product={quickViewProduct}
          preselectedSize={preselectedSize}
          onClose={() => setQuickViewProduct(null)}
          onAddToCart={(cartItem) => {
            handleAddToCart(cartItem);
            setAuthToast(`✨ ${cartItem.product?.title || 'Item'} added to cart!`);
            setTimeout(() => setAuthToast(null), 3000);
          }}
          onBuyNow={(cartItem) => {
            handleAddToCart(cartItem);
            const itemsAfterAdd = [...cartItems, cartItem];
            const totalSubtotal = itemsAfterAdd.reduce((sum, item) => sum + ((item.price || 0) * (item.quantity || 1)), 0);
            const { discount } = evaluateCartPromo(findPromo(promosList, autoAppliedPromo), itemsAfterAdd);
            const stdShip = boutiqueSettings?.standardShippingPrice !== undefined ? Number(boutiqueSettings.standardShippingPrice) : 99;
            const freeThresh = boutiqueSettings?.freeShippingThreshold !== undefined ? Number(boutiqueSettings.freeShippingThreshold) : 1500;
            const ship = (freeThresh > 0 && totalSubtotal >= freeThresh) || totalSubtotal === 0 || stdShip === 0 ? 0 : stdShip;
            handleCheckoutTrigger({
              subtotal: totalSubtotal,
              appliedDiscount: discount,
              shipping: ship,
              finalTotal: Math.max(0, totalSubtotal - discount + ship)
            });
          }}
          onOpenFullDetail={(prod) => {
            setSelectedProduct(prod);
            setQuickViewProduct(null);
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          cartItems={cartItems}
          onToggleFavorite={handleToggleFavorite}
          isFavorite={favorites.includes(quickViewProduct.id)}
        />
      )}
    </>
  );
}
