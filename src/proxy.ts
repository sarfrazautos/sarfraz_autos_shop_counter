import { VIEW_POINTS } from '@/lib/scheme-permission';
import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { getAdminSession, getDefaultLandingPath, verifyRiderDeviceToken } from '@/lib/session';

function isStaffPageAllowed(pathname: string, allowedPages: string[]): boolean {
  if (pathname === '/dashboard/counter') return allowedPages.includes('counter');
  if (pathname === '/dashboard/orders') return allowedPages.includes('orders');
  if (pathname === '/dashboard/sale-returns') return allowedPages.includes('sale-returns');
  if (pathname === '/dashboard/trade-schemes') return allowedPages.includes('trade-schemes');
  return false;
}

function isStaffApiAllowed(pathname: string, method: string, allowedPages: string[]): boolean {
  const hasCounter = allowedPages.includes('counter');
  const hasOrders = allowedPages.includes('orders');
  const hasReturns = allowedPages.includes('sale-returns');
  const hasSchemes = allowedPages.includes('trade-schemes');

  if (pathname === '/api/orders') {
    if (method === 'POST') return hasCounter;
    if (method === 'GET') return hasCounter || hasOrders || hasReturns;
    return false;
  }
  if (pathname.startsWith('/api/orders/')) {
    return method === 'GET' && (hasOrders || hasReturns);
  }
  if (pathname === '/api/sale-returns') {
    return (method === 'GET' || method === 'POST') && hasReturns;
  }
  if (pathname === '/api/claims') {
    return (method === 'GET' || method === 'PATCH') && hasReturns;
  }
  if (pathname === '/api/trade-schemes') {
    return (method === 'GET' || method === 'POST') && hasSchemes;
  }
  if (pathname.startsWith('/api/trade-schemes/')) {
    return (method === 'GET' || method === 'PUT') && hasSchemes;
  }
  if (pathname === '/api/products') {
    return method === 'GET' && (hasCounter || hasOrders || hasReturns || hasSchemes);
  }
  if (pathname === '/api/counter-points') return method === 'GET' && hasCounter && allowedPages.includes(VIEW_POINTS);
  if (pathname === '/api/customers') {
    if (method === 'POST') return hasCounter;
    return method === 'GET' && (hasCounter || hasOrders || hasReturns);
  }
  if (pathname === '/api/branches') {
    return method === 'GET' && (hasCounter || hasOrders || hasReturns);
  }
  if (pathname === '/api/couriers') {
    return method === 'GET' && (hasCounter || hasOrders);
  }
  if (pathname === '/api/bank-accounts') {
    return method === 'GET' && (hasCounter || hasOrders);
  }
  if (pathname === '/api/reorder-list') {
    return method === 'POST' && (hasCounter || hasOrders);
  }
  if (pathname.startsWith('/api/proofs/')) return method === 'GET' && (hasCounter || hasOrders || hasReturns);
  if (pathname === '/api/upload') {
    return method === 'POST' && (hasCounter || hasOrders || hasReturns);
  }
  return false;
}

export default async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  const adminUser = await getAdminSession(request);
  const isAuthenticated = Boolean(adminUser);

  // 1. Root redirect: authenticated to role landing page, unauthenticated to /auth
  if (pathname === '/') {
    if (adminUser) {
      return NextResponse.redirect(new URL(getDefaultLandingPath(adminUser), request.url));
    }
    return NextResponse.redirect(new URL('/auth', request.url));
  }

  // 2. Prevent already-authenticated users from staying on login page
  if (pathname === '/auth') {
    if (adminUser) {
      return NextResponse.redirect(new URL(getDefaultLandingPath(adminUser), request.url));
    }
    return NextResponse.next();
  }

  // 3. Frontend Route Guard: Lock all /dashboard routes & enforce staff page permissions
  if (pathname.startsWith('/dashboard')) {
    if (!isAuthenticated || !adminUser) {
      const loginUrl = new URL('/auth', request.url);
      loginUrl.searchParams.set('redirect', pathname);
      return NextResponse.redirect(loginUrl);
    }
    if (adminUser.userType === 'staff' && adminUser.allowedPages.length === 0) {
      return NextResponse.redirect(new URL('/auth?error=no_permissions', request.url));
    }
    if (adminUser.userType === 'staff' && !isStaffPageAllowed(pathname, adminUser.allowedPages)) {
      return NextResponse.redirect(new URL(getDefaultLandingPath(adminUser), request.url));
    }
  }

  // 4. Backend API Route Guard: Lock all private API routes
  if (pathname.startsWith('/api')) {
    // Only Better Auth endpoints are public; rider location ping requires per-device token
    if (pathname.startsWith('/api/auth')) {
      return NextResponse.next();
    }

    const riderPingMatch = pathname.match(/^\/api\/riders\/([^/]+)\/location$/);
    if (riderPingMatch && request.method === 'POST') {
      const riderId = riderPingMatch[1];
      const deviceToken = request.headers.get('x-rider-token');
      if (await verifyRiderDeviceToken(riderId, deviceToken)) {
        return NextResponse.next();
      }
    }

    const riderProfileMatch = pathname.match(/^\/api\/riders\/([^/]+)$/);
    if (riderProfileMatch && request.method === 'GET') {
      const riderId = riderProfileMatch[1];
      const deviceToken = request.headers.get('x-rider-token');
      if (await verifyRiderDeviceToken(riderId, deviceToken)) {
        return NextResponse.next();
      }
    }

    if (!isAuthenticated || !adminUser) {
      return NextResponse.json(
        {
          success: false,
          error: 'Unauthorized: Administrator authentication required to access this endpoint.',
        },
        { status: 401 }
      );
    }

    if (adminUser.userType === 'staff' && !isStaffApiAllowed(pathname, request.method, adminUser.allowedPages)) {
      return NextResponse.json(
        {
          success: false,
          error: 'Forbidden: Staff account does not have permission for this endpoint.',
        },
        { status: 403 }
      );
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    /*
     * Match all request paths except:
     * - _next/static (static chunks)
     * - _next/image (image optimization)
     * - favicon.ico, logo.png, icon.png, apple-icon.png (public branding assets)
     * - static image formats (.svg, .png, .jpg, .jpeg, .gif, .webp)
     */
    '/((?!_next/static|_next/image|(?:favicon\\.ico|logo\\.png|icon\\.png|icon-32\\.png|apple-icon\\.png)$|images/).*)',
  ],
};
