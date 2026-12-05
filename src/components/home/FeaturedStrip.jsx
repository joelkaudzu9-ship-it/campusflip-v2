import { motion } from 'framer-motion';
import { ShoppingBasket, Sparkles } from 'lucide-react';
import { money } from '../../lib/listings';

/** Full-price "Featured" row that fills the flash slot when no flash deal is running. */
export default function FeaturedStrip({ items, onOpen, totalListings }) {
  if (!items.length) return null;
  return (
    <section className="cf-featured" aria-label="Featured on CampusFlip">
      <div className="cf-featured-head">
        <h2><Sparkles size={17} /> Featured</h2>
        <p>{totalListings ? `${totalListings} active listings` : 'Picked from campus sellers'}</p>
      </div>
      <div className="cf-featured-row">
        {items.map((item, i) => (
          <motion.button
            key={item.id}
            type="button"
            className="cf-featured-card"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: i * 0.05 }}
            whileTap={{ scale: 0.96 }}
            onClick={() => onOpen(item)}
          >
            <span className="cf-featured-photo">
              {item.image ? <img src={item.image} alt="" loading="lazy" /> : <ShoppingBasket size={26} />}
            </span>
            <strong>{item.title}</strong>
            <b>{money(item.price)}</b>
          </motion.button>
        ))}
      </div>
    </section>
  );
}
