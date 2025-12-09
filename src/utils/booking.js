const Booking = require('../models/Booking');
const moment = require('moment');

class BookingService {
    async generateReferenceCode() {
        const date = moment().format('YYYYMMDD');
        const random = Math.floor(1000 + Math.random() * 9000);
        return `BK-${date}-${random}`;
    }

    async checkSlotAvailability(slotId, startTime, endTime, excludeBookingId = null) {
        const query = {
            slotId,
            status: 'booked',
            $or: [
                {
                    startTime: { $lt: new Date(endTime) },
                    endTime: { $gt: new Date(startTime) }
                }
            ]
        };

        if (excludeBookingId) {
            query._id = { $ne: excludeBookingId };
        }

        const overlappingBooking = await Booking.findOne(query);
        return !overlappingBooking;
    }

    async getAreaAvailability(areaId, startTime, endTime) {
        const bookings = await Booking.aggregate([
            {
                $lookup: {
                    from: 'parkingslots',
                    localField: 'slotId',
                    foreignField: '_id',
                    as: 'slot'
                }
            },
            {
                $unwind: '$slot'
            },
            {
                $match: {
                    'slot.areaId': areaId,
                    status: 'booked',
                    startTime: { $lt: new Date(endTime) },
                    endTime: { $gt: new Date(startTime) }
                }
            },
            {
                $group: {
                    _id: '$slotId',
                    count: { $sum: 1 }
                }
            }
        ]);

        return bookings.reduce((acc, booking) => {
            acc[booking._id.toString()] = true;
            return acc;
        }, {});
    }

    async validateBookingTime(startTime, endTime) {
        const now = new Date();
        const start = new Date(startTime);
        const end = new Date(endTime);

        // Booking must be in future
        if (start < now) {
            throw new Error('Booking start time must be in the future');
        }

        // Minimum booking duration (15 minutes)
        const minDuration = 15 * 60 * 1000; // 15 minutes in milliseconds
        if (end - start < minDuration) {
            throw new Error('Minimum booking duration is 15 minutes');
        }

        // Maximum booking duration (24 hours)
        const maxDuration = 24 * 60 * 60 * 1000; // 24 hours in milliseconds
        if (end - start > maxDuration) {
            throw new Error('Maximum booking duration is 24 hours');
        }

        return true;
    }
}

module.exports = new BookingService();