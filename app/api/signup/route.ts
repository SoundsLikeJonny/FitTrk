export const dynamic = 'force-dynamic'
import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { DEFAULT_SEX, isSex } from '@/lib/nutrition'
import { normaliseEmail } from '@/lib/auth-email'
import bcrypt from 'bcryptjs'

export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const { email, password, name, sex } = body ?? {}

    // `typeof` first: `String(123)` would otherwise pass the falsy guard and create an account
    // whose address is "123". normaliseEmail returns null for a non-string or blank value.
    const normalisedEmail = normaliseEmail(email)
    if (!normalisedEmail || !password) {
      return NextResponse.json({ error: 'Email and password are required' }, { status: 400 })
    }

    if (sex !== undefined && sex !== null && !isSex(sex)) {
      return NextResponse.json({ error: 'sex must be male or female' }, { status: 400 })
    }

    const existing = await prisma.user.findUnique({ where: { email: normalisedEmail } })
    if (existing) {
      return NextResponse.json({ error: 'An account with this email already exists' }, { status: 409 })
    }

    const hashed = await bcrypt.hash(password, 12)
    const user = await prisma.user.create({
      data: {
        email: normalisedEmail,
        name: name ?? normalisedEmail.split('@')?.[0] ?? 'User',
        password: hashed,
        settings: {
          create: {
            weightLb: 165,
            mode: 'cut',
            sex: isSex(sex) ? sex : DEFAULT_SEX,
          },
        },
      },
    })

    return NextResponse.json({ id: user.id, email: user.email, name: user.name })
  } catch (error: any) {
    console.error('Signup error:', error)
    return NextResponse.json({ error: 'Failed to create account' }, { status: 500 })
  }
}
