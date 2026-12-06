import express from 'express';
import mongoose from 'mongoose';
import { body, validationResult } from 'express-validator';
import Tanker from '../models/Tanker.js';
import Village from '../models/Village.js';

const router = express.Router();

const handleValidation = (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(422).json({ errors: errors.array() });
  }
  return null;
};

router.get('/', async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(1000, Math.max(1, parseInt(req.query.limit, 10) || 50));
    const skip = (page - 1) * limit;

    const [data, total] = await Promise.all([
      Tanker.find().populate('village', 'name state district').sort({ dispatchDate: -1 }).skip(skip).limit(limit),
      Tanker.countDocuments()
    ]);
    res.json({ data, total, page, pages: Math.ceil(total / limit) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Update tanker status
router.patch('/:id', [
  body('status').isIn(['Pending', 'Enroute', 'Delivered', 'Maintenance']).withMessage('Status must be one of: Pending, Enroute, Delivered, Maintenance'),
], async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ error: 'Invalid tanker ID' });
    }
    const validationError = handleValidation(req, res);
    if (validationError) return;

    const { status } = req.body;
    const tanker = await Tanker.findByIdAndUpdate(req.params.id, { status }, { new: true, runValidators: true })
      .populate('village', 'name state district');
    if (!tanker) {
      return res.status(404).json({ error: 'Tanker not found' });
    }
    res.json(tanker);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Create new tanker assignment
router.post('/', [
  body('village').isString().notEmpty().withMessage('Village ID or Name is required'),
  body('capacityLiters').isFloat({ gt: 0 }).withMessage('Capacity must be a positive number'),
  body('dispatchDate').isISO8601().toDate().withMessage('Dispatch date must be a valid date'),
  body('estimatedArrival').optional({ nullable: true }).isISO8601().toDate().withMessage('Estimated arrival must be a valid date'),
  body('priority').optional().isIn(['Low', 'Normal', 'High', 'Critical']).withMessage('Priority must be Low, Normal, High, or Critical'),
  body('tankerNumber').optional().isString().trim().isLength({ max: 32 }),
  body('driverName').optional().isString().trim().isLength({ max: 100 }),
  body('driverContact').optional().isString().trim().isLength({ max: 20 }),
], async (req, res) => {
  try {
    const validationError = handleValidation(req, res);
    if (validationError) return;

    // Look up the village by ObjectId OR by name (case-insensitive)
    let village = null;
    const villageQuery = req.body.village.trim();
    if (mongoose.Types.ObjectId.isValid(villageQuery)) {
      village = await Village.findById(villageQuery).select('name');
    }
    if (!village) {
      village = await Village.findOne({ 
        name: new RegExp(`^${villageQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') 
      }).select('name');
    }
    if (!village) {
      return res.status(404).json({ error: `District "${villageQuery}" not found in database` });
    }

    const {
      tankerNumber = '',
      driverName = '',
      driverContact = '',
      dispatchDate,
      estimatedArrival,
      priority = 'Normal',
      capacityLiters,
    } = req.body;

    const newTanker = new Tanker({
      village: village._id,
      villageName: village.name,
      tankerNumber: String(tankerNumber).trim().toUpperCase(),
      driverName: String(driverName).trim(),
      driverContact: String(driverContact).trim(),
      dispatchDate,
      ...(estimatedArrival ? { estimatedArrival } : {}),
      priority,
      capacityLiters: Number(capacityLiters),
      status: 'Pending',
    });
    await newTanker.save();
    await newTanker.populate('village', 'name state district');
    res.status(201).json(newTanker);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Delete tanker assignment
router.delete('/:id', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ error: 'Invalid tanker ID' });
    }
    const tanker = await Tanker.findByIdAndDelete(req.params.id);
    if (!tanker) {
      return res.status(404).json({ error: 'Tanker mission not found' });
    }
    res.json({ message: 'Tanker mission deleted successfully', id: req.params.id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;

