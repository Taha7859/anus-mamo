const Booking = require('../models/Booking');
const ParkingSlot = require('../models/ParkingSlot');
const ParkingArea = require('../models/ParkingArea');
const bookingService = require('../utils/booking');
const emailService = require('../utils/email');
const socketService = require('../utils/socket');

class BookingController {
    // Create new booking
    async createBooking(req, res) {
        try {
            const { slotId, startTime, endTime, areaId } = req.body;
            const userId = req.user._id;

            // Validate booking time
            await bookingService.validateBookingTime(startTime, endTime);

            // Check slot availability
            const isAvailable = await bookingService.checkSlotAvailability(slotId, startTime, endTime);
            if (!isAvailable) {
                return res.status(400).json({ error: 'Selected slot is not available for the requested time' });
            }

            // Verify slot exists and is active
            const slot = await ParkingSlot.findOne({ _id: slotId, status: 'active' });
            if (!slot) {
                return res.status(404).json({ error: 'Parking slot not found or inactive' });
            }

            // Verify area exists
            const area = await ParkingArea.findById(areaId);
            if (!area || !area.isActive) {
                return res.status(404).json({ error: 'Parking area not found or inactive' });
            }

            // Generate reference code
            const referenceCode = await bookingService.generateReferenceCode();

            // Create booking
            const booking = new Booking({
                userId,
                slotId,
                areaId,
                startTime,
                endTime,
                referenceCode
            });

            await booking.save();

            // Send email notification
            const userEmail = req.user.email;
            const bookingDetails = {
                referenceCode: booking.referenceCode,
                areaName: area.name,
                slotLabel: slot.label,
                startTime: booking.startTime,
                endTime: booking.endTime
            };

            emailService.sendBookingConfirmation(userEmail, bookingDetails);

            // Emit real-time update
            socketService.emitAvailabilityUpdate(areaId, slotId, 'booked');
            socketService.emitNewBooking(areaId, {
                bookingId: booking._id,
                slotId,
                startTime: booking.startTime,
                endTime: booking.endTime
            });

            res.status(201).json({
                message: 'Booking created successfully',
                booking: {
                    id: booking._id,
                    referenceCode: booking.referenceCode,
                    slotId: booking.slotId,
                    areaId: booking.areaId,
                    startTime: booking.startTime,
                    endTime: booking.endTime,
                    status: booking.status
                }
            });
        } catch (error) {
            if (error.message.includes('Minimum booking') || error.message.includes('Maximum booking')) {
                return res.status(400).json({ error: error.message });
            }
            res.status(500).json({ error: 'Failed to create booking' });
        }
    }

    // Get user bookings
    async getUserBookings(req, res) {
        try {
            const userId = req.user._id;
            const { status, upcoming } = req.query;

            let query = { userId };

            if (status) {
                query.status = status;
            }

            if (upcoming === 'true') {
                query.endTime = { $gt: new Date() };
            }

            const bookings = await Booking.find(query)
                .populate('slotId', 'label type')
                .populate('areaId', 'name address')
                .sort({ startTime: -1 });

            const formattedBookings = bookings.map(booking => ({
                id: booking._id,
                referenceCode: booking.referenceCode,
                area: {
                    id: booking.areaId._id,
                    name: booking.areaId.name,
                    address: booking.areaId.address
                },
                slot: {
                    id: booking.slotId._id,
                    label: booking.slotId.label,
                    type: booking.slotId.type
                },
                startTime: booking.startTime,
                endTime: booking.endTime,
                status: booking.status,
                createdAt: booking.createdAt
            }));

            res.json({
                bookings: formattedBookings,
                count: formattedBookings.length
            });
        } catch (error) {
            res.status(500).json({ error: 'Failed to fetch bookings' });
        }
    }

    // Get single booking
    async getBookingById(req, res) {
        try {
            const { bookingId } = req.params;
            const userId = req.user._id;

            const booking = await Booking.findById(bookingId)
                .populate('slotId', 'label type')
                .populate('areaId', 'name address')
                .populate('userId', 'name email');

            if (!booking) {
                return res.status(404).json({ error: 'Booking not found' });
            }

            // Check if user owns the booking or is admin
            if (booking.userId._id.toString() !== userId.toString() && req.user.role !== 'admin') {
                return res.status(403).json({ error: 'Access denied' });
            }

            res.json({
                booking: {
                    id: booking._id,
                    referenceCode: booking.referenceCode,
                    user: {
                        id: booking.userId._id,
                        name: booking.userId.name,
                        email: booking.userId.email
                    },
                    area: {
                        id: booking.areaId._id,
                        name: booking.areaId.name,
                        address: booking.areaId.address
                    },
                    slot: {
                        id: booking.slotId._id,
                        label: booking.slotId.label,
                        type: booking.slotId.type
                    },
                    startTime: booking.startTime,
                    endTime: booking.endTime,
                    status: booking.status,
                    createdAt: booking.createdAt,
                    updatedAt: booking.updatedAt
                }
            });
        } catch (error) {
            res.status(500).json({ error: 'Failed to fetch booking' });
        }
    }

    // Cancel booking
    async cancelBooking(req, res) {
        try {
            const { bookingId } = req.params;
            const userId = req.user._id;

            const booking = await Booking.findById(bookingId)
                .populate('slotId', 'label')
                .pop}