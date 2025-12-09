const ParkingArea = require('../models/ParkingArea');
const ParkingSlot = require('../models/ParkingSlot');
const Booking = require('../models/Booking');
const bookingService = require('../utils/booking');

class ParkingController {
    // Get all parking areas
    async getAllAreas(req, res) {
        try {
            const areas = await ParkingArea.find({ isActive: true });
            
            // Get availability for each area
            const areasWithAvailability = await Promise.all(
                areas.map(async (area) => {
                    const slots = await ParkingSlot.find({ areaId: area._id, status: 'active' });
                    const bookedSlots = await Booking.countDocuments({
                        areaId: area._id,
                        status: 'booked',
                        endTime: { $gt: new Date() }
                    });
                    
                    return {
                        id: area._id,
                        name: area.name,
                        address: area.address,
                        description: area.description,
                        capacity: area.capacity,
                        totalSlots: slots.length,
                        availableSlots: slots.length - bookedSlots,
                        slots
                    };
                })
            );

            res.json(areasWithAvailability);
        } catch (error) {
            res.status(500).json({ error: 'Failed to fetch parking areas' });
        }
    }

    // Get single area with slots
    async getAreaById(req, res) {
        try {
            const { areaId } = req.params;
            
            const area = await ParkingArea.findById(areaId);
            if (!area || !area.isActive) {
                return res.status(404).json({ error: 'Parking area not found' });
            }

            const slots = await ParkingSlot.find({ areaId: area._id });
            const bookedSlots = await Booking.find({
                areaId: area._id,
                status: 'booked',
                endTime: { $gt: new Date() }
            }).select('slotId');

            const bookedSlotIds = bookedSlots.map(b => b.slotId.toString());

            const slotsWithStatus = slots.map(slot => ({
                id: slot._id,
                label: slot.label,
                type: slot.type,
                status: slot.status,
                isAvailable: !bookedSlotIds.includes(slot._id.toString()) && slot.status === 'active'
            }));

            res.json({
                area: {
                    id: area._id,
                    name: area.name,
                    address: area.address,
                    description: area.description,
                    capacity: area.capacity
                },
                slots: slotsWithStatus,
                availableCount: slotsWithStatus.filter(s => s.isAvailable).length,
                totalSlots: slots.length
            });
        } catch (error) {
            res.status(500).json({ error: 'Failed to fetch parking area' });
        }
    }

    // Check availability for time range
    async checkAvailability(req, res) {
        try {
            const { areaId } = req.params;
            const { startTime, endTime } = req.query;

            if (!startTime || !endTime) {
                return res.status(400).json({ error: 'Start time and end time are required' });
            }

            const unavailableSlots = await bookingService.getAreaAvailability(
                areaId,
                startTime,
                endTime
            );

            const allSlots = await ParkingSlot.find({ areaId, status: 'active' });

            const availability = allSlots.map(slot => ({
                slotId: slot._id,
                label: slot.label,
                type: slot.type,
                isAvailable: !unavailableSlots[slot._id.toString()]
            }));

            res.json({
                areaId,
                startTime,
                endTime,
                availability,
                availableCount: availability.filter(s => s.isAvailable).length,
                totalSlots: allSlots.length
            });
        } catch (error) {
            res.status(500).json({ error: 'Failed to check availability' });
        }
    }

    // Admin: Create new area
    async createArea(req, res) {
        try {
            const { name, address, description, capacity, location } = req.body;

            const area = new ParkingArea({
                name,
                address,
                description,
                capacity,
                location
            });

            await area.save();

            res.status(201).json({
                message: 'Parking area created successfully',
                area: {
                    id: area._id,
                    name: area.name,
                    address: area.address,
                    capacity: area.capacity
                }
            });
        } catch (error) {
            res.status(500).json({ error: 'Failed to create parking area' });
        }
    }

    // Admin: Add slot to area
    async addSlot(req, res) {
        try {
            const { areaId } = req.params;
            const { label, type = 'normal' } = req.body;

            const area = await ParkingArea.findById(areaId);
            if (!area) {
                return res.status(404).json({ error: 'Parking area not found' });
            }

            // Check capacity
            const existingSlots = await ParkingSlot.countDocuments({ areaId });
            if (existingSlots >= area.capacity) {
                return res.status(400).json({ error: 'Parking area has reached maximum capacity' });
            }

            const slot = new ParkingSlot({
                areaId,
                label,
                type
            });

            await slot.save();

            res.status(201).json({
                message: 'Parking slot added successfully',
                slot: {
                    id: slot._id,
                    label: slot.label,
                    type: slot.type,
                    areaId: slot.areaId
                }
            });
        } catch (error) {
            res.status(500).json({ error: 'Failed to add parking slot' });
        }
    }

    // Admin: Update slot
    async updateSlot(req, res) {
        try {
            const { slotId } = req.params;
            const updates = req.body;

            const slot = await ParkingSlot.findById(slotId);
            if (!slot) {
                return res.status(404).json({ error: 'Parking slot not found' });
            }

            Object.assign(slot, updates);
            await slot.save();

            res.json({
                message: 'Parking slot updated successfully',
                slot: {
                    id: slot._id,
                    label: slot.label,
                    type: slot.type,
                    status: slot.status,
                    areaId: slot.areaId
                }
            });
        } catch (error) {
            res.status(500).json({ error: 'Failed to update parking slot' });
        }
    }
}

module.exports = new ParkingController();