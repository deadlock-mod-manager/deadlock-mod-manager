import { Card } from "@deadlock-mods/ui/components/card";
import { Skeleton } from "@deadlock-mods/ui/components/skeleton";

export const SourceDirectorySkeleton = () => (
  <div className='grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-3'>
    {Array.from({ length: 6 }, (_, index) => (
      <Card className='overflow-hidden shadow-none' key={index}>
        <Skeleton className='h-24 w-full rounded-none' />
        <div className='space-y-3 p-4'>
          <div className='flex items-center gap-3'>
            <Skeleton className='size-10 rounded-md' />
            <div className='space-y-1.5'>
              <Skeleton className='h-4 w-36' />
              <Skeleton className='h-3 w-24' />
            </div>
          </div>
          <Skeleton className='h-3.5 w-full' />
          <Skeleton className='h-3.5 w-2/3' />
          <div className='flex justify-between pt-2'>
            <Skeleton className='h-3 w-40' />
            <Skeleton className='h-8 w-16' />
          </div>
        </div>
      </Card>
    ))}
  </div>
);
