import { motion } from 'framer-motion';

const ChatGptIcon = ({ size = 20, className = "" }: { size?: number, className?: string }) => (
  <svg 
    width={size} 
    height={size} 
    viewBox="0 0 24 24" 
    fill="currentColor" 
    className={className}
    xmlns="http://www.w3.org/2000/svg"
  >
    <path d="M22.2819 9.8211a5.9847 5.9847 0 0 0-.5157-4.9108 6.0462 6.0462 0 0 0-6.5098-2.9A6.0651 6.0651 0 0 0 4.9807 4.1818a5.9847 5.9847 0 0 0-3.9977 2.9 6.0462 6.0462 0 0 0 .7427 7.0966 5.98 5.98 0 0 0 .511 4.9107 6.051 6.051 0 0 0 6.5146 2.9001A5.9847 5.9847 0 0 0 13.2599 24a6.0557 6.0557 0 0 0 5.7718-4.2058 5.9894 5.9894 0 0 0 3.988-2.9001 6.0462 6.0462 0 0 0-.7378-7.073zm-9.022 12.6081a4.4755 4.4755 0 0 1-2.8764-1.0408l.1419-.0804 4.7783-2.7582a.7948.7948 0 0 0 .3927-.6813v-6.7369l2.02 1.1686a.071.071 0 0 1 .038.052v5.5826a4.504 4.504 0 0 1-4.4945 4.4944zm-9.6607-4.1254a4.4708 4.4708 0 0 1-.5346-3.0137l.142.0852 4.783 2.7582a.7712.7712 0 0 0 .7806 0l5.8428-3.3685v2.3324a.0804.0804 0 0 1-.0332.0615L9.74 19.9502a4.4992 4.4992 0 0 1-6.1408-1.6464zM2.3408 7.8956a4.485 4.485 0 0 1 2.3655-1.9728V11.6a.7664.7664 0 0 0 .3879.6765l5.8144 3.3543-2.0201 1.1685a.0757.0757 0 0 1-.071 0l-4.8303-2.7865A4.504 4.504 0 0 1 2.3408 7.8956zm16.0993 3.8558L12.5973 8.3829v-2.3324a.0804.0804 0 0 1 .0332-.0615l4.3178-2.4952a4.4992 4.4992 0 0 1 2.683 8.09zM11.1712 1.57a4.485 4.485 0 0 1 2.8764 1.0408l-.1419.0804-4.7783 2.7582a.7948.7948 0 0 0-.3927.6813V12.868l-2.02-1.1686a.071.071 0 0 1-.038-.052V6.0648A4.504 4.504 0 0 1 11.1712 1.57zm.9242 7.009l-2.6173 1.5113v3.0227l2.6173 1.5113 2.6173-1.5113V10.0902L12.0954 8.579z"/>
  </svg>
);

const ChatGPTButton = () => {
  const gptUrl = "https://chatgpt.com/g/g-69d4021214188191b4e95486d00710dc-mayra";

  return (
    <motion.a
      href={gptUrl}
      target="_blank"
      rel="noopener noreferrer"
      initial={{ opacity: 0, scale: 0.8, y: 20 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      whileHover={{ scale: 1.1, y: -5 }}
      whileTap={{ scale: 0.9 }}
      className="fixed bottom-24 right-6 z-40 flex items-center justify-center w-12 h-12 bg-white/5 backdrop-blur-xl border border-white/10 rounded-full text-white/40 hover:text-white hover:bg-white/10 hover:border-white/20 transition-all duration-300 shadow-2xl group"
      title="Falar com IA da Mayra"
    >
      <ChatGptIcon size={20} className="group-hover:scale-110 transition-transform duration-300" />
      
      {/* Tooltip opcional ao passar o mouse */}
      <span className="absolute right-16 px-3 py-1.5 rounded-xl bg-white/5 backdrop-blur-md border border-white/10 text-[9px] font-black uppercase tracking-widest text-white/40 opacity-0 group-hover:opacity-100 pointer-events-none transition-opacity duration-300 whitespace-nowrap">
        IA da Mayra
      </span>
    </motion.a>
  );
};

export default ChatGPTButton;
