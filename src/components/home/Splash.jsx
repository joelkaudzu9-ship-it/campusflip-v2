import { AnimatePresence, motion } from 'framer-motion';
import { springPhysics } from '../../lib/motion';

export default function Splash({ show }) {
  return (
    <AnimatePresence>
      {show && (
        <motion.div
          className="cf-splash"
          exit={{ opacity: 0, scale: 1.05, filter: 'blur(10px)' }}
          transition={{ duration: 0.6, ease: 'easeInOut' }}
        >
          <motion.img
            src="/logo.png"
            alt="CampusFlip: Buy. Sell. Meet."
            width="220"
            height="220"
            className="cf-splash-image"
            initial={{ opacity: 0, y: 20, scale: 0.92 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ ...springPhysics, delay: 0.1 }}
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.8 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ delay: 0.6, type: 'spring' }}
            style={{ marginTop: 20 }}
          >
            <span className="cf-block-loader"></span>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
