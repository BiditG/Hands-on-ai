import type { GetServerSideProps } from 'next'

export const getServerSideProps: GetServerSideProps = async ({ query }) => {
  const courseId = typeof query.courseId === 'string' ? query.courseId : ''
  return {
    redirect: {
      destination: courseId ? '/join?courseId=' + encodeURIComponent(courseId) : '/join',
      permanent: false,
    },
  }
}

export default function CourseAccessPage(): null {
  return null
}
