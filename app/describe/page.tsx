import { auth } from '@/auth'
import { redirect } from 'next/navigation'
import { DescribeView } from './_components/describe-view'

export default async function DescribePage() {
  const session = await auth()
  if (!session?.user) redirect('/login')
  return <DescribeView />
}
