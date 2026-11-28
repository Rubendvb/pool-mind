import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import { safeNextPath } from '@/lib/sharing'

// Routes reachable without a session:
// - /login: sign-in page
// - /auth/callback: email confirmation link exchanges the code for a session here
// - /api/push/notify: authenticates itself (CRON_SECRET for Vercel Cron, user session for POST)
const PUBLIC_ROUTES = ['/login', '/auth/callback', '/api/push/notify']

export async function middleware(request: NextRequest) {
  const response = NextResponse.next({ request })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (cookiesToSet) => {
          cookiesToSet.forEach(({ name, value, options }) => {
            response.cookies.set(name, value, options)
          })
        },
      },
    },
  )

  let user = null
  try {
    const { data } = await supabase.auth.getUser()
    user = data.user
  } catch {
    // If auth check fails, treat as unauthenticated
  }

  const isPublic = PUBLIC_ROUTES.some((r) =>
    request.nextUrl.pathname.startsWith(r),
  )

  if (!user && !isPublic) {
    // Keep where the user was going (e.g. an invitation link) across the login
    const login = new URL('/login', request.url)
    const target = request.nextUrl.pathname + request.nextUrl.search
    if (target !== '/') login.searchParams.set('next', target)
    return NextResponse.redirect(login)
  }

  if (user && request.nextUrl.pathname === '/login') {
    const next = safeNextPath(request.nextUrl.searchParams.get('next'))
    return NextResponse.redirect(new URL(next, request.url))
  }

  return response
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|manifest.json|sw.js|icons).*)',
  ],
}
