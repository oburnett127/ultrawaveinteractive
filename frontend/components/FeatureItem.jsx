import { Box, Typography } from "@mui/material";
import styles from './FeatureItem.module.css';

// Reusable feature item for icons
function FeatureItem({ icon, label }) {
  return (
    <Box display="flex" flexDirection="column" alignItems="center">
      <div className={styles.itemContainer}>
        <Typography
          variant="subtitle1"
          textAlign="center"
          fontSize={{ xs: "28px", sm: "30px", md: "32px" }}
          fontWeight={500}
        >
          {label}
        </Typography>

        <div className={styles.iconContainer}>
          {icon}
        </div>
      </div>
    </Box>
  );
}

export default FeatureItem;