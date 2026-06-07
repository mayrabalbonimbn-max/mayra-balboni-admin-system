import eclipse01 from '@/assets/portfolio/eclipse-01.jpg';
import eclipse02 from '@/assets/portfolio/eclipse-02.jpg';
import portrait01 from '@/assets/portfolio/portrait-01.jpg';
import portrait02 from '@/assets/portfolio/portrait-02.jpg';
import editorial01 from '@/assets/portfolio/editorial-01.jpg';
import editorial02 from '@/assets/portfolio/editorial-02.jpg';
import editorial03 from '@/assets/portfolio/editorial-03.jpg';
import fineart01 from '@/assets/portfolio/fineart-01.jpg';
import fineart02 from '@/assets/portfolio/fineart-02.jpg';
import personal01 from '@/assets/portfolio/personal-01.jpg';

export type Category = 'Todos' | 'Retrato' | 'Editorial' | 'Fine Art' | 'Pessoal';

export interface PortfolioImage {
  id: string | number;
  src: string;
  title: string;
  category: Exclude<Category, 'Todos'>;
  year: string;
  aspect: 'portrait' | 'landscape' | 'square';
  description?: string;
}

export interface Project {
  id: string | number;
  slug: string;
  title: string;
  category: Exclude<Category, 'Todos'>;
  year: string;
  coverImage: string;
  images: string[] | { url: string }[];
  description: string;
  aspect: 'portrait' | 'landscape' | 'square';
}

export const projects: Project[] = [];

// Flatten for grid compatibility
export const portfolioImages: PortfolioImage[] = projects.map((p) => ({
  id: p.id,
  src: p.coverImage,
  title: p.title,
  category: p.category,
  year: p.year,
  aspect: p.aspect,
}));

export const categories: Category[] = ['Todos', 'Retrato', 'Editorial', 'Fine Art', 'Pessoal'];
