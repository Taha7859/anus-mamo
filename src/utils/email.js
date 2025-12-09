const nodemailer = require('nodemailer');

class EmailService {
    constructor() {
        this.transporter = nodemailer.createTransport({
            host: process.env.SMTP_HOST,
            port: process.env.SMTP_PORT,
            secure: false,
            auth: {
                user: process.env.SMTP_USER,
                pass: process.env.SMTP_PASS
            }
        });
    }

    async sendBookingConfirmation(userEmail, bookingDetails) {
        const mailOptions = {
            from: process.env.EMAIL_FROM,
            to: userEmail,
            subject: 'Parking Booking Confirmation',
            html: `
                <h2>Booking Confirmed!</h2>
                <p>Your parking booking has been confirmed.</p>
                <h3>Booking Details:</h3>
                <ul>
                    <li>Reference Code: ${bookingDetails.referenceCode}</li>
                    <li>Parking Area: ${bookingDetails.areaName}</li>
                    <li>Slot: ${bookingDetails.slotLabel}</li>
                    <li>Start Time: ${new Date(bookingDetails.startTime).toLocaleString()}</li>
                    <li>End Time: ${new Date(bookingDetails.endTime).toLocaleString()}</li>
                </ul>
                <p>Thank you for using our parking service!</p>
            `
        };

        try {
            await this.transporter.sendMail(mailOptions);
            return true;
        } catch (error) {
            console.error('Email sending error:', error);
            return false;
        }
    }

    async sendBookingCancellation(userEmail, bookingDetails) {
        const mailOptions = {
            from: process.env.EMAIL_FROM,
            to: userEmail,
            subject: 'Parking Booking Cancelled',
            html: `
                <h2>Booking Cancelled</h2>
                <p>Your parking booking has been cancelled.</p>
                <h3>Cancelled Booking Details:</h3>
                <ul>
                    <li>Reference Code: ${bookingDetails.referenceCode}</li>
                    <li>Parking Area: ${bookingDetails.areaName}</li>
                    <li>Slot: ${bookingDetails.slotLabel}</li>
                    <li>Original Start Time: ${new Date(bookingDetails.startTime).toLocaleString()}</li>
                    <li>Cancelled At: ${new Date().toLocaleString()}</li>
                </ul>
                <p>If this was a mistake, please contact support.</p>
            `
        };

        try {
            await this.transporter.sendMail(mailOptions);
            return true;
        } catch (error) {
            console.error('Email sending error:', error);
            return false;
        }
    }
}

module.exports = new EmailService();