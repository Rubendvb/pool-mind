import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import { safeNextPath } from '@/lib/sharing'

// Routes reachable without a session:
// - /login: sign-in page
// - /auth/callback: email confirmation link exchanges the code for a session here
// - /api/push/notify: authenticates itself (CRON_SECRET for Vercel Cron, user session for POST)
const PUBLIC_ROUTES = ['/login', '/auth/callback', '/api/push/notify']

export async function middleware(request: NextRequest) {
  let response = NextResponse.next({ request })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (cookiesToSet, headers) => {
          // Refreshed tokens also go to this request: otherwise the Server
          // Components would read the expired one and refresh it again
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          response = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) => {
            response.cookies.set(name, value, options)
          })
          // No-store headers: a response with session cookies must not be cached
          Object.entries(headers ?? {}).forEach(([name, value]) => response.headers.set(name, value))
        },
      },
    },
  )

  // A redirect must carry the refreshed cookies too
  const redirect = (url: URL) => {
    const res = NextResponse.redirect(url)
    response.cookies.getAll().forEach((cookie) => res.cookies.set(cookie))
    for (const name of ['cache-control', 'expires', 'pragma']) {
      const value = response.headers.get(name)
      if (value) res.headers.set(name, value)
    }
    return res
  }

  // This runs on every navigation and prefetch. getClaims() checks the token's
  // signature without a network call when the project uses asymmetric JWT
  // signing keys (otherwise it asks the Auth server, like getUser()).
  let signedIn = false
  try {
    const { data } = await supabase.auth.getClaims()
    signedIn = !!data?.claims.sub
  } catch {
    // If auth check fails, treat as unauthenticated
  }

  const isPublic = PUBLIC_ROUTES.some((r) =>
    request.nextUrl.pathname.startsWith(r),
  )

  if (!signedIn && !isPublic) {
    // Keep where the user was going (e.g. an invitation link) across the login
    const login = new URL('/login', request.url)
    const target = request.nextUrl.pathname + request.nextUrl.search
    if (target !== '/') login.searchParams.set('next', target)
    return redirect(login)
  }

  if (signedIn && request.nextUrl.pathname === '/login') {
    const next = safeNextPath(request.nextUrl.searchParams.get('next'))
    return redirect(new URL(next, request.url))
  }

  return response
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|manifest.json|sw.js|icons).*)',
  ],
}
